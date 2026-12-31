/** The thread of one loaded model: it loads it once and runs it on request. */
import { extractErrorMessage } from "@checkstack/common";
import type { FromModel, ToModel } from "./onnx-protocol";
import type { TtsSession } from "./onnx-runtime";
import { onnxWebRuntime } from "./onnx-session";

declare const self: Worker;

const post = (message: FromModel) => self.postMessage(message);

let session: TtsSession | undefined;

async function handle(message: ToModel): Promise<Float32Array | undefined> {
  if (message.type === "load") {
    session = await onnxWebRuntime.createSession(message);
    return undefined;
  }
  if (!session) throw new Error("The speech model is not loaded");
  return session.run(message);
}

self.addEventListener("message", (event: MessageEvent<ToModel>) => {
  const message = event.data;
  void handle(message).then(
    (wave) => post({ type: "done", id: message.id, wave }),
    (error: unknown) =>
      post({
        type: "failed",
        id: message.id,
        message: extractErrorMessage(error),
      }),
  );
});
