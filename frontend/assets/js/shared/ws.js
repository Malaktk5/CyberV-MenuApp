/**
 * Subscribe to live backend events over WebSocket (/ws) with automatic reconnect.
 *
 * Staff connections use the existing session cookie.
 * Customer tracking connections provide their private tracking token.
 *
 * Returns a cleanup function that closes the socket without reconnecting.
 */
// Open an authenticated WebSocket subscription and return its cleanup function.
export function subscribeEvents(onEvent, options = {}) {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';

    const params = new URLSearchParams();

    if (options.token) {
        params.set('token', options.token);
    }

    const query = params.toString();
    const url = `${proto}${location.host}/ws${query ? `?${query}` : ''}`;

    let socket = null;
    let retryMs = 1000;
    let timer = null;
    let closed = false;

    // Create the WebSocket connection and configure message and reconnect handlers.
    function connect() {
        if (closed) return;

        socket = new WebSocket(url);

        socket.onopen = () => {
            retryMs = 1000;
        };

        socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);

                if (data && data.type) {
                    onEvent(data);
                }
            } catch {
                // Ignore non-JSON messages such as ping/pong.
            }
        };

        socket.onclose = () => {
            if (closed) return;

            timer = window.setTimeout(connect, retryMs);
            retryMs = Math.min(retryMs * 2, 10000);
        };

        socket.onerror = () => {
            // The close event handles reconnection.
            if (socket) socket.close();
        };
    }

    connect();

    return () => {
        closed = true;

        if (timer !== null) {
            window.clearTimeout(timer);
            timer = null;
        }

        if (socket) {
            socket.close();
            socket = null;
        }
    };
}