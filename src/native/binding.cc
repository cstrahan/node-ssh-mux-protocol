#include <napi.h>
#include <uv.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <string.h>
#include <errno.h>
#include <unistd.h>
#include <fcntl.h>

/**
 * sendWithFd(socketFd: number, data: Buffer, fds: number[]): number
 *
 * Sends data over a Unix domain socket with file descriptors attached
 * via SCM_RIGHTS ancillary data (sendmsg).
 *
 * Returns the number of bytes sent.
 */
Napi::Value SendWithFd(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 3) {
    Napi::TypeError::New(env, "Expected 3 arguments: socketFd, data, fds")
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  int socket_fd = info[0].As<Napi::Number>().Int32Value();
  Napi::Buffer<uint8_t> data = info[1].As<Napi::Buffer<uint8_t>>();
  Napi::Array fds_array = info[2].As<Napi::Array>();

  uint32_t num_fds = fds_array.Length();
  if (num_fds == 0 || num_fds > 3) {
    Napi::RangeError::New(env, "fds array must have 1-3 elements")
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  int fds[3];
  for (uint32_t i = 0; i < num_fds; i++) {
    fds[i] = fds_array.Get(i).As<Napi::Number>().Int32Value();
  }

  struct msghdr msg;
  struct iovec iov;
  memset(&msg, 0, sizeof(msg));

  iov.iov_base = data.Data();
  iov.iov_len = data.Length();
  msg.msg_iov = &iov;
  msg.msg_iovlen = 1;

  // Ancillary data buffer for SCM_RIGHTS
  size_t cmsg_space = CMSG_SPACE(num_fds * sizeof(int));
  char* cmsg_buf = new char[cmsg_space];
  memset(cmsg_buf, 0, cmsg_space);

  msg.msg_control = cmsg_buf;
  msg.msg_controllen = cmsg_space;

  struct cmsghdr* cmsg = CMSG_FIRSTHDR(&msg);
  cmsg->cmsg_level = SOL_SOCKET;
  cmsg->cmsg_type = SCM_RIGHTS;
  cmsg->cmsg_len = CMSG_LEN(num_fds * sizeof(int));
  memcpy(CMSG_DATA(cmsg), fds, num_fds * sizeof(int));

  ssize_t sent = sendmsg(socket_fd, &msg, 0);
  delete[] cmsg_buf;

  if (sent < 0) {
    int err = errno;
    if (err == EAGAIN || err == EWOULDBLOCK) {
      Napi::Error::New(env, "EAGAIN").ThrowAsJavaScriptException();
    } else {
      Napi::Error::New(env, std::string("sendmsg failed: ") + strerror(err))
          .ThrowAsJavaScriptException();
    }
    return env.Null();
  }

  return Napi::Number::New(env, static_cast<double>(sent));
}

/**
 * Context for a uv_poll-based writable wait.
 * We dup() the fd because libuv only supports one watcher per fd, and
 * Node's net.Socket already has an internal uv_pipe_t on the original fd.
 */
struct PollWritableContext {
  uv_poll_t poll_handle;
  napi_deferred deferred;
  napi_env env;
  int dup_fd;
};

static void poll_close_cb(uv_handle_t* handle) {
  PollWritableContext* ctx = static_cast<PollWritableContext*>(handle->data);
  close(ctx->dup_fd);
  delete ctx;
}

static void poll_writable_cb(uv_poll_t* handle, int status, int events) {
  PollWritableContext* ctx = static_cast<PollWritableContext*>(handle->data);

  uv_poll_stop(handle);

  if (status < 0) {
    napi_value msg;
    napi_create_string_utf8(ctx->env, uv_strerror(status),
                            NAPI_AUTO_LENGTH, &msg);
    napi_value error;
    napi_create_error(ctx->env, nullptr, msg, &error);
    napi_reject_deferred(ctx->env, ctx->deferred, error);
  } else {
    napi_value undefined;
    napi_get_undefined(ctx->env, &undefined);
    napi_resolve_deferred(ctx->env, ctx->deferred, undefined);
  }

  uv_close((uv_handle_t*)handle, poll_close_cb);
}

/**
 * pollWritable(fd: number): Promise<void>
 *
 * Waits for a file descriptor to become writable by registering a
 * uv_poll handle for UV_WRITABLE on the event loop. Resolves the
 * returned promise as soon as the fd is writable.
 */
Napi::Value PollWritable(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Expected 1 argument: fd")
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  int fd = info[0].As<Napi::Number>().Int32Value();

  // dup with CLOEXEC so our uv_poll_t doesn't collide with Node's internal
  // watcher and the fd doesn't leak to child processes.
  int dup_fd = fcntl(fd, F_DUPFD_CLOEXEC, 0);
  if (dup_fd < 0) {
    Napi::Error::New(env, std::string("fcntl F_DUPFD_CLOEXEC failed: ") + strerror(errno))
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  uv_loop_t* loop;
  napi_get_uv_event_loop(env, &loop);

  napi_deferred deferred;
  napi_value promise;
  napi_create_promise(env, &deferred, &promise);

  PollWritableContext* ctx = new PollWritableContext();
  ctx->deferred = deferred;
  ctx->env = env;
  ctx->dup_fd = dup_fd;
  ctx->poll_handle.data = ctx;

  int r = uv_poll_init(loop, &ctx->poll_handle, dup_fd);
  if (r < 0) {
    close(dup_fd);
    napi_value msg;
    napi_create_string_utf8(env, uv_strerror(r), NAPI_AUTO_LENGTH, &msg);
    napi_value error;
    napi_create_error(env, nullptr, msg, &error);
    napi_reject_deferred(env, deferred, error);
    delete ctx;
    return Napi::Value(env, promise);
  }

  r = uv_poll_start(&ctx->poll_handle, UV_WRITABLE, poll_writable_cb);
  if (r < 0) {
    napi_value msg;
    napi_create_string_utf8(env, uv_strerror(r), NAPI_AUTO_LENGTH, &msg);
    napi_value error;
    napi_create_error(env, nullptr, msg, &error);
    napi_reject_deferred(env, deferred, error);
    // Handle was initialized — must close before freeing.
    uv_close((uv_handle_t*)&ctx->poll_handle, poll_close_cb);
    return Napi::Value(env, promise);
  }

  return Napi::Value(env, promise);
}

/**
 * Pipe(): [number, number]
 *
 * Creates a pipe via pipe(2) and returns [readFd, writeFd].
 */
Napi::Value Pipe(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  int pipefd[2];
  if (pipe(pipefd) < 0) {
    Napi::Error::New(env, std::string("pipe failed: ") + strerror(errno))
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  // Set CLOEXEC on both ends to prevent leaking to child processes
  for (int i = 0; i < 2; i++) {
    int flags = fcntl(pipefd[i], F_GETFD);
    if (flags < 0 || fcntl(pipefd[i], F_SETFD, flags | FD_CLOEXEC) < 0) {
      int err = errno;
      close(pipefd[0]);
      close(pipefd[1]);
      Napi::Error::New(env, std::string("fcntl FD_CLOEXEC failed: ") + strerror(err))
          .ThrowAsJavaScriptException();
      return env.Null();
    }
  }

  Napi::Array result = Napi::Array::New(env, 2);
  result.Set(static_cast<uint32_t>(0), Napi::Number::New(env, pipefd[0]));
  result.Set(static_cast<uint32_t>(1), Napi::Number::New(env, pipefd[1]));
  return result;
}

/**
 * CloseFd(fd: number): void
 *
 * Closes a file descriptor via close(2).
 */
Napi::Value CloseFd(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  if (info.Length() < 1) {
    Napi::TypeError::New(env, "Expected 1 argument: fd")
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  int fd = info[0].As<Napi::Number>().Int32Value();
  if (close(fd) < 0) {
    Napi::Error::New(env, std::string("close failed: ") + strerror(errno))
        .ThrowAsJavaScriptException();
  }

  return env.Undefined();
}

/**
 * OpenDevNull(): number
 *
 * Opens /dev/null with O_RDWR and returns the file descriptor.
 */
Napi::Value OpenDevNull(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();

  int fd = open("/dev/null", O_RDWR | O_CLOEXEC);
  if (fd < 0) {
    Napi::Error::New(env, std::string("open /dev/null failed: ") + strerror(errno))
        .ThrowAsJavaScriptException();
    return env.Null();
  }

  return Napi::Number::New(env, fd);
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("sendWithFd", Napi::Function::New(env, SendWithFd));
  exports.Set("pollWritable", Napi::Function::New(env, PollWritable));
  exports.Set("pipe", Napi::Function::New(env, Pipe));
  exports.Set("closeFd", Napi::Function::New(env, CloseFd));
  exports.Set("openDevNull", Napi::Function::New(env, OpenDevNull));
  return exports;
}

NODE_API_MODULE(fd_passing, Init)
