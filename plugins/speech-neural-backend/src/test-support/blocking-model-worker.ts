/**
 * Speaks the model thread's protocol and blocks its thread for a run, as a real
 * model does, so the test can see that the caller's thread stays free.
 */
import type { FromModel, ToModel } from "../onnx-protocol";

declare const self: Worker;

const post = (message: FromModel) => self.postMessage(message);

self.addEventListener("message", (event: MessageEvent<ToModel>) => {
  const message = event.data;
  if (message.type === "load") {
    post(
      message.modelPath === "missing"
        ? { type: "failed", id: message.id, message: "no such model" }
        : { type: "done", id: message.id },
    );
    return;
  }
  const until = performance.now() + message.speed * 1000;
  while (performance.now() < until);
  post({
    type: "done",
    id: message.id,
    wave: Float32Array.from(message.ids),
  });
});
