/*
 * ccstatusline-client, compiled: what the shell script of the same name does
 * when a render server answers, in one small process instead of a shell and
 * the five programs it runs. scripts/build.ts builds it where there is a C
 * compiler, and puts the script beside it as ccstatusline-client.sh.
 *
 * Everything else is the script's work: without a server, when the server
 * cannot draw or takes too long, or with arguments that are not a draw's, this
 * runs the script in its place, with the same standard input. See
 * src/utils/render-server.ts for the protocol.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/un.h>
#include <unistd.h>

extern char **environ;

#define PROTOCOL "ccstatusline-render 1"
#define SCRIPT_NAME "ccstatusline-client.sh"
#define CLIENT_PID_ENV "CCSTATUSLINE_CLIENT_PID"
#define CLIENT_DEADLINE_ENV "CCSTATUSLINE_CLIENT_DEADLINE"

typedef struct {
    char *data;
    size_t length, capacity;
} Buffer;

static char **arguments;

static void append(Buffer *buffer, const char *data, size_t length) {
    if (buffer->length + length > buffer->capacity) {
        size_t capacity = buffer->capacity ? buffer->capacity : 65536;
        while (capacity < buffer->length + length)
            capacity *= 2;
        char *grown = realloc(buffer->data, capacity);
        if (!grown)
            exit(1);
        buffer->data = grown;
        buffer->capacity = capacity;
    }
    memcpy(buffer->data + buffer->length, data, length);
    buffer->length += length;
}

/* With its NUL, which ends a field of the request */
static void append_field(Buffer *buffer, const char *field) {
    append(buffer, field, strlen(field) + 1);
}

/* 0 at the end of the stream, -1 on an error or a timeout */
static int read_all(int fd, Buffer *buffer) {
    char chunk[65536];
    for (;;) {
        ssize_t count = read(fd, chunk, sizeof chunk);
        if (count > 0)
            append(buffer, chunk, (size_t)count);
        else if (count == 0)
            return 0;
        else if (errno != EINTR)
            return -1;
    }
}

static int write_all(int fd, const char *data, size_t length) {
    while (length > 0) {
        ssize_t count = write(fd, data, length);
        if (count < 0) {
            if (errno == EINTR)
                continue;
            return -1;
        }
        data += count;
        length -= (size_t)count;
    }
    return 0;
}

static int send_all(int fd, const char *data, size_t length) {
    while (length > 0) {
        ssize_t count = send(fd, data, length, MSG_NOSIGNAL);
        if (count < 0) {
            if (errno == EINTR)
                continue;
            return -1;
        }
        data += count;
        length -= (size_t)count;
    }
    return 0;
}

/* Becomes the script; input is what was read of standard input, if any was */
static void run_script(const Buffer *input) {
    char script[PATH_MAX + sizeof SCRIPT_NAME];
    ssize_t length = readlink("/proc/self/exe", script, PATH_MAX);
    if (length <= 0)
        exit(1);
    script[length] = '\0';
    strcpy(strrchr(script, '/') + 1, SCRIPT_NAME);

    if (input) {
        int fd = memfd_create("status", 0);
        if (fd < 0 || write_all(fd, input->data, input->length) < 0
            || lseek(fd, 0, SEEK_SET) < 0 || dup2(fd, STDIN_FILENO) < 0)
            exit(1);
        if (fd != STDIN_FILENO)
            close(fd);
    }
    arguments[0] = script;
    execv(script, arguments);
    perror(script);
    exit(1);
}

/* As run_script, for a server that is there but did not draw: the script must
 * neither ask it again nor start another */
static void run_script_directly(const Buffer *input) {
    setenv("CCSTATUSLINE_CLIENT_DIRECT", "1", 1);
    run_script(input);
}

/* As run_script, when nothing listens on the socket: the script starts a
 * server without asking first, as it can't ask without socat */
static void run_script_without_server(const Buffer *input) {
    setenv("CCSTATUSLINE_CLIENT_NO_SERVER", "1", 1);
    run_script(input);
}

static struct timeval answer_timeout(void) {
    const char *configured = getenv("CCSTATUSLINE_CLIENT_TIMEOUT");
    char *end = NULL;
    double seconds = configured && *configured ? strtod(configured, &end) : 0;
    /* Zero would wait for ever */
    if (!end || *end != '\0' || !(seconds > 0 && seconds < 3600))
        seconds = 2;
    struct timeval timeout = { .tv_sec = (time_t)seconds };
    timeout.tv_usec = (suseconds_t)((seconds - (double)timeout.tv_sec) * 1e6);
    if (timeout.tv_sec == 0 && timeout.tv_usec == 0)
        timeout.tv_usec = 1;
    return timeout;
}

static int socket_address(struct sockaddr_un *address) {
    const char *configured = getenv("CCSTATUSLINE_SOCKET");
    const char *home = getenv("HOME");
    int length;
    memset(address, 0, sizeof *address);
    address->sun_family = AF_UNIX;
    if (configured && *configured)
        length = snprintf(address->sun_path, sizeof address->sun_path, "%s", configured);
    else if (home)
        length = snprintf(address->sun_path, sizeof address->sun_path, "%s/.cache/ccstatusline/render/server.sock", home);
    else
        return -1;
    return length > 0 && (size_t)length < sizeof address->sun_path ? 0 : -1;
}

int main(int argc, char **argv) {
    arguments = argv;
    const char *config = "";
    if (argc == 3 && strcmp(argv[1], "--config") == 0)
        config = argv[2];
    else if (argc != 1)
        run_script(NULL);
    if (isatty(STDIN_FILENO))
        run_script(NULL);

    Buffer input = { 0 };
    char cwd[PATH_MAX];
    struct sockaddr_un address;
    /* The script drops NULs, which would end the request early */
    if (read_all(STDIN_FILENO, &input) < 0 || (input.length > 0 && memchr(input.data, '\0', input.length))
        || !getcwd(cwd, sizeof cwd) || socket_address(&address) < 0)
        run_script(&input);

    int server = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (server < 0)
        run_script(&input);
    struct timeval timeout = answer_timeout();
    /* When this client stops waiting, in epoch milliseconds: the server skips
     * a request still queued then */
    struct timeval now;
    gettimeofday(&now, NULL);
    long long deadline = ((long long)now.tv_sec + timeout.tv_sec) * 1000
        + ((long long)now.tv_usec + timeout.tv_usec) / 1000;
    setsockopt(server, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof timeout);
    setsockopt(server, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof timeout);
    if (connect(server, (struct sockaddr *)&address, sizeof address) < 0) {
        /* Too busy to take another connection, so there is a server */
        if (errno == EAGAIN)
            run_script_directly(&input);
        run_script_without_server(&input);
    }

    Buffer request = { 0 };
    append_field(&request, PROTOCOL);
    append_field(&request, cwd);
    append_field(&request, config);
    for (char **entry = environ; *entry; entry++)
        if (**entry && strncmp(*entry, CLIENT_PID_ENV "=", sizeof CLIENT_PID_ENV) != 0
            && strncmp(*entry, CLIENT_DEADLINE_ENV "=", sizeof CLIENT_DEADLINE_ENV) != 0)
            append_field(&request, *entry);
    /* This process: the server looks for the terminal above it */
    char client_pid[sizeof CLIENT_PID_ENV + 24];
    snprintf(client_pid, sizeof client_pid, "%s=%ld", CLIENT_PID_ENV, (long)getpid());
    append_field(&request, client_pid);
    char client_deadline[sizeof CLIENT_DEADLINE_ENV + 24];
    snprintf(client_deadline, sizeof client_deadline, "%s=%lld", CLIENT_DEADLINE_ENV, deadline);
    append_field(&request, client_deadline);
    append(&request, "", 1);
    append(&request, input.data ? input.data : "", input.length);
    append(&request, "", 1);

    Buffer answer = { 0 };
    if (send_all(server, request.data, request.length) < 0 || read_all(server, &answer) < 0
        || answer.length < 3 || memcmp(answer.data, "ok\n", 3) != 0)
        run_script_directly(&input);
    return write_all(STDOUT_FILENO, answer.data + 3, answer.length - 3) < 0;
}
