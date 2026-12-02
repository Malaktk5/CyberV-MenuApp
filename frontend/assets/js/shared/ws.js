/**
 * Subscribe to live backend events over WebSocket (/ws) with automatic reconnect.
 * Returns a cleanup function that closes the socket without reconnecting.
 */
export function subscribeEvents(onEvent) {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const url = `${proto}${location.host}/ws`;
    let socket = null;
    let retryMs = 1000;
    let timer = null;
    let closed = false;

    function connect() {
        if (closed) return;
        socket = new WebSocket(url);

        socket.onopen = () => {
            retryMs = 1000;
        };

        socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (data && data.type) onEvent(data);
            } catch {
                // Ignore non-JSON messages (e.g., ping/pong or manual test strings)
            }
        };

        socket.onclose = () => {
            if (closed) return;
            timer = window.setTimeout(connect, retryMs);
            retryMs = Math.min(retryMs * 2, 10000);
        };
    }

    connect();

    return () => {
        closed = true;
        if (timer) window.clearTimeout(timer);
        if (socket) socket.close();
    };
}
