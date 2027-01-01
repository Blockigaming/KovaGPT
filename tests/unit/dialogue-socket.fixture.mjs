export function mockDialogue(provider) {
  return (url) => {
    const frames = [];
    provider.push([url, { frames }]);
    const socket = {
      send(data) {
        const frame = JSON.parse(data);
        frames.push(frame);
        if (frame.close_socket) {
          socket.onmessage({ data: JSON.stringify({ audio: "SUQz" }) });
          socket.onmessage({ data: JSON.stringify({ is_final: true }) });
        }
      },
      close() {},
    };
    queueMicrotask(() => socket.onopen());
    return socket;
  };
}
