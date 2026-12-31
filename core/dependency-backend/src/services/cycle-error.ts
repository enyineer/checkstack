/** A new edge would close a circle of dependencies. */
export class DependencyCycleError extends Error {
  readonly systemIds: string[];
  constructor({ systemIds }: { systemIds: string[] }) {
    super("Cannot create dependency: it would form a circular chain.");
    this.name = "DependencyCycleError";
    this.systemIds = systemIds;
  }
}
