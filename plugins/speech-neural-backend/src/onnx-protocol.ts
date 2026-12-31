/** Messages between the engine and the thread that runs a model. */
export type ToModel =
  | { type: "load"; id: number; modelPath: string; threads: number }
  | {
      type: "run";
      id: number;
      ids: readonly number[];
      style: Float32Array;
      speed: number;
    };

export type FromModel =
  | { type: "done"; id: number; wave?: Float32Array }
  | { type: "failed"; id: number; message: string };
