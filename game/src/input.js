// Mouse and keyboard translation only: converts browser events into game coordinates
// and named commands, then hands them to main.js. No game rules live here.

export function attachInput(canvas, handlers) {
  const toGame = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * (canvas.width / rect.width),
      y: (event.clientY - rect.top) * (canvas.height / rect.height),
    };
  };

  canvas.addEventListener("mousemove", (event) => handlers.onMove(toGame(event)));
  canvas.addEventListener("mousedown", (event) => {
    const pos = toGame(event);
    if (event.button === 2) handlers.onCancel();
    else handlers.onClick(pos);
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  canvas.addEventListener("mouseleave", () => handlers.onLeave());

  const KEY_COMMANDS = {
    ArrowUp: "up", KeyW: "up",
    ArrowDown: "down", KeyS: "down",
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right", KeyR: "danger",
    Enter: "confirm", Space: "confirm",
    Tab: "nextUnit", KeyE: "endTurn",
    Escape: "cancel", KeyH: "help", KeyM: "mute",
  };
  window.addEventListener("keydown", (event) => {
    const command = KEY_COMMANDS[event.code];
    if (!command) return;
    if (event.code === "Tab" || event.code === "Space" || event.code.startsWith("Arrow")) {
      event.preventDefault();
    }
    handlers.onCommand(command);
  });
}
