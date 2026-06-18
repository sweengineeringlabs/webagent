// FFI globals injected by Cranelift at compile time when running native.
// These declarations allow tsc --noEmit to type-check embedded TS sources.

// WebSocket
declare function jst_ws_connect(url: string, timeoutMs?: number): number;
declare function jst_ws_send_recv(handle: number, json: string, timeoutMs?: number): string;
declare function jst_ws_get_events(handle: number): string;
declare function jst_ws_close(handle: number): void;

// Filesystem
declare function just_fs_read_file(path: string): string;
declare function just_fs_write_file(path: string, data: string): number;
declare function just_fs_exists(path: string): number;
declare function just_fs_mkdir(path: string): number;
declare function just_fs_remove(path: string): number;
declare function just_fs_temp_dir(): string;
declare function just_fs_temp_file(ext: string, content: string): string;

// Path
declare function just_path_join(base: string, rel: string): string;
declare function just_path_resolve(path: string): string;
declare function just_path_dirname(path: string): string;

// Process
declare function just_spawn_sync(cmd: string, args: string): string;
declare function just_spawn(cmd: string, args: string): number;
declare function just_process_kill(pid: number): number;
declare function just_process_exit(code: number): void;
declare function just_process_env(key: string): string;
declare function just_process_cwd(): string;

// HTTP
declare function just_http_get(url: string): string;
declare function just_fetch_with_options(url: string, method: string, headers: string, body: string): string;

// Request/Response FFI (server-side worker API).
// Host sets the current request before calling the worker; worker reads
// fields via just_request_*, produces a response via just_response_new,
// and registers it via just_set_current_response before returning.
// Handles must be freed by whoever owns them (worker frees response,
// host frees request); string returns from accessors must be freed
// via just_string_free.
declare function just_request_new(method: string, url: string, headers: string, body: string): number;
declare function just_request_method(handle: number): string;
declare function just_request_url(handle: number): string;
declare function just_request_headers(handle: number): string;
declare function just_request_body(handle: number): string;
declare function just_request_free(handle: number): void;
declare function just_response_new(body: string, status: number, headers: string): number;
declare function just_response_status(handle: number): number;
declare function just_response_body(handle: number): string;
declare function just_response_headers(handle: number): string;
declare function just_response_free(handle: number): void;
declare function just_current_request(): number;
declare function just_set_current_request(handle: number): void;
declare function just_current_response(): number;
declare function just_set_current_response(handle: number): void;
declare function just_string_free(ptr: number): void;

// Idiomatic Request/Response constructors.  `new Request(method, url, headers, body)`
// and `new Response(body, status, headers)` lower directly to just_request_new
// and just_response_new — the returned number is a handle, not a class instance,
// so pass it straight to just_set_current_response / just_request_method / etc.
declare class Request {
    constructor(method: string, url: string, headers: string, body: string);
}
declare class Response {
    constructor(body: string, status: number, headers: string);
}
