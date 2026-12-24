import { Plug } from "lucide-react";
import {
  DataTable,
  DynamicIcon,
  ResultVerdictLine,
  Spinner,
  StatusBadge,
  timeColumn,
  type ListColumns,
  type RowActionSet,
} from "@checkstack/ui";
import {
  simpleTestEnvelope,
  type ConnectionTestResult,
  type LucideIconName,
} from "@checkstack/common";
import type { ProviderConnectionRedacted } from "@checkstack/integration-common";
import { presentConnectionStatus } from "./connectionStatus.logic";

/** The saved connections of one provider, each with its last test result. */
export const ConnectionsTable = ({
  connections,
  icon,
  testResults,
  can,
  testingId,
  checkingUsageId,
  onTest,
  onEdit,
  onDelete,
}: {
  connections: ProviderConnectionRedacted[];
  /** The provider's icon, in front of each name. */
  icon: LucideIconName;
  /** The results of the tests run on this page, by connection id. */
  testResults: Record<string, ConnectionTestResult>;
  can: ConnectionActionGates;
  testingId?: string;
  /** The connection whose uses are being looked up before it is deleted. */
  checkingUsageId?: string;
  onTest: (connectionId: string) => void;
  onEdit: (connection: ProviderConnectionRedacted) => void;
  onDelete: (connection: ProviderConnectionRedacted) => void;
}) => {
  const columns: ListColumns<ProviderConnectionRedacted> = {
    status: {
      cell: (conn) => <ConnectionStatus testResult={testResults[conn.id]} />,
      width: "9rem",
    },
    name: {
      text: (conn) => conn.name,
      badge: () => (
        <span className="grid size-6 shrink-0 place-items-center rounded-md border border-border bg-surface-inset text-muted-foreground">
          <DynamicIcon name={icon} className="h-3.5 w-3.5" />
        </span>
      ),
    },
    facts: [
      timeColumn<ProviderConnectionRedacted>({
        id: "created",
        header: "Created",
        mode: "date",
        value: (conn) => conn.createdAt,
      }),
    ],
    actions: (connection) =>
      connectionActions({
        connection,
        isTesting: testingId === connection.id,
        isCheckingUsage: checkingUsageId === connection.id,
        can,
        onTest,
        onEdit,
        onDelete,
      }),
  };
  return (
    <DataTable
      noun={{ singular: "connection", plural: "connections" }}
      data={connections}
      columns={columns}
      getRowId={(conn) => conn.id}
      // No second panel surface inside the page.
      surface={false}
    />
  );
};

interface ConnectionStatusProps {
  testResult: ConnectionTestResult | undefined;
}

/**
 * The result of the last test, the same in the table and on the phone card: a neutral "Not tested yet" before any test runs,
 * "Working" (up) on success and "Not working" (down) on failure, each as a
 * Porcelain status glyph plus word. A failure adds the ResultVerdictLine
 * with the reason.
 */
const ConnectionStatus = ({ testResult }: ConnectionStatusProps) => {
  const { label, status } = presentConnectionStatus({ testResult });
  if (!testResult || testResult.ok || !testResult.message) {
    return <StatusBadge size="sm" status={status} label={label} />;
  }
  // A failed test keeps its reason on the row, not only in a toast.
  return (
    <div className="flex flex-col gap-1">
      <StatusBadge size="sm" status={status} label={label} />
      <ResultVerdictLine
        subject="Connection test"
        className="text-xs"
        result={simpleTestEnvelope({ success: false, message: testResult.message })}
      />
    </div>
  );
};

/** Which per-connection actions the caller may use (from the procedure gates). */
export interface ConnectionActionGates {
  test: boolean;
  edit: boolean;
  delete: boolean;
}

interface ConnectionActionsProps {
  connection: ProviderConnectionRedacted;
  can: ConnectionActionGates;
  isTesting: boolean;
  isCheckingUsage: boolean;
  onTest: (connectionId: string) => void;
  onEdit: (connection: ProviderConnectionRedacted) => void;
  onDelete: (connection: ProviderConnectionRedacted) => void;
}

/** What the caller may do with one connection, each action on its own gate. */
const connectionActions = ({
  connection,
  can,
  isTesting,
  isCheckingUsage,
  onTest,
  onEdit,
  onDelete,
}: ConnectionActionsProps): RowActionSet | undefined => {
  const test = {
    label: "Test",
    icon: isTesting ? Spinner : Plug,
    disabledReason: isTesting ? "Testing the connection" : undefined,
    onClick: () => onTest(connection.id),
  };
  const edit = { kind: "edit", onClick: () => onEdit(connection) } as const;
  const remove = {
    kind: "delete",
    disabledReason: isCheckingUsage ? "Checking what uses the connection" : undefined,
    onClick: () => onDelete(connection),
  } as const;
  if (can.edit) {
    return {
      primary: edit,
      more: [...(can.test ? [test] : []), ...(can.delete ? [remove] : [])],
    };
  }
  if (can.test) return { primary: test, more: can.delete ? [remove] : [] };
  if (can.delete) return { primary: remove };
  return undefined;
};
