/**
 * Runs loads of which only the newest one counts: a slower, older answer (or
 * its failure) is dropped.
 */
export function createLatestRequest() {
  let newest = 0;
  return async <T>({
    load,
    onLoaded,
    onError,
  }: {
    load: () => Promise<T>;
    onLoaded: (value: T) => void;
    onError: (error: unknown) => void;
  }): Promise<void> => {
    const request = ++newest;
    let value: T;
    try {
      value = await load();
    } catch (error) {
      if (request === newest) onError(error);
      return;
    }
    if (request === newest) onLoaded(value);
  };
}
