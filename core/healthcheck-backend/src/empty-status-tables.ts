import { healthCheckAnnouncedStates, healthCheckSystemEnvironments } from "./schema";

interface SelectingDb {
  select: (...fields: never[]) => { from: (table: never) => unknown };
}

/**
 * Test-only: a mock database whose announced-health and system-environment
 * tables are empty. Mocks that answer their selects in order then need not
 * know when the code under test looks at those two.
 */
export function withEmptyStatusTables<TDb extends object>(db: TDb): TDb {
  const mock = db as TDb & SelectingDb;
  const select = mock.select;
  mock.select = ((...fields: never[]) => ({
    from: (table: never) =>
      table === healthCheckAnnouncedStates || table === healthCheckSystemEnvironments
        ? { where: () => Promise.resolve([]) }
        : select(...fields).from(table),
  })) as typeof mock.select;
  return db;
}
