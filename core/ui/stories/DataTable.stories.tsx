import { useState, type ReactElement } from "react";
import type { Meta, StoryObj } from "@storybook/react";
import { BellOff, Pencil, Plus, Trash2 } from "lucide-react";
import type { StatusKind } from "@checkstack/common";
import {
  DataTable,
  DataTableFilterBar,
  EMPTY_TABLE_FILTERS,
  isFacetConstrained,
  selectedFacetValue,
  systemsColumn,
  teamColumn,
  timeColumn,
  type DataTableFacetControl,
  type DataTableFilterState,
  type ListColumns,
} from "../src/components/DataTable";
import { Badge } from "../src/components/Badge";
import { Button } from "../src/components/Button";
import { Card } from "../src/components/Card";
import { Checkbox } from "../src/components/Checkbox";
import { Label } from "../src/components/Label";
import { ListEmptyState } from "../src/components/ListEmptyState";
import { SettingsSection } from "../src/components/SettingsPageLayout";
import { Tabs } from "../src/components/Tabs";

const meta: Meta = {
  title: "Components/Data/DataTable",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

interface Service {
  id: string;
  name: string;
  team: string;
  region: string;
  owner: string;
  status: StatusKind;
  latencyMs: number;
  checks: number;
  lastRun: string | null;
}

const services: Service[] = [
  { id: "1", name: "api-gateway", team: "Platform", region: "Frankfurt", owner: "Alex Kim", status: "up", latencyMs: 42, checks: 6, lastRun: "2026-01-12T09:30:00Z" },
  { id: "2", name: "billing-worker", team: "Payments", region: "Dublin", owner: "Sam Ortiz", status: "degraded", latencyMs: 340, checks: 3, lastRun: "2026-01-12T09:29:00Z" },
  { id: "3", name: "cache", team: "Platform", region: "Frankfurt", owner: "Alex Kim", status: "down", latencyMs: 0, checks: 2, lastRun: "2026-01-12T09:28:00Z" },
  { id: "4", name: "search-index", team: "Discovery", region: "Oregon", owner: "Priya Nair", status: "up", latencyMs: 88, checks: 4, lastRun: null },
  { id: "5", name: "notifications", team: "Growth", region: "Oregon", owner: "Jo Weber", status: "up", latencyMs: 120, checks: 1, lastRun: "2026-01-12T09:12:00Z" },
];

const longNames: Service[] = services.map((service, index) => ({
  ...service,
  name:
    index % 2 === 0
      ? `${service.name}: customer-facing checkout and payment confirmation service for every region in Europe and North America`
      : `${service.name}_internal_worker_with_a_name_that_has_no_space_at_all_and_never_ends_production`,
  team: "Customer-facing platform services and shared edge components",
}));

const WORD = { up: "Up", degraded: "Degraded", down: "Down" } as const;
const word = (service: Service) =>
  service.status in WORD ? WORD[service.status as keyof typeof WORD] : "No data";

const noun = { singular: "service", plural: "services" };

/** The columns by what they are; order and card follow from that. */
const columns: ListColumns<Service> = {
  status: {
    value: (service) => ({ status: service.status, word: word(service) }),
    sortValue: (service) => ["down", "degraded", "up"].indexOf(service.status),
    filterValue: (service) => service.status,
    filterOptions: [
      { value: "up", label: "Up" },
      { value: "degraded", label: "Degraded" },
      { value: "down", label: "Down" },
    ],
  },
  name: { text: (service) => service.name, to: (service) => `/services/${service.id}` },
  facts: [
    {
      id: "latency",
      header: "Latency",
      priority: "high",
      card: true,
      numeric: true,
      sortValue: (service) => service.latencyMs,
      cell: (service) => (service.status === "down" ? "-" : `${service.latencyMs} ms`),
    },
    teamColumn({ teams: (service) => [service.team] }),
    timeColumn({ id: "lastRun", header: "Last run", value: (service) => service.lastRun }),
  ],
  actions: (service) => ({
    primary: { label: "Edit", icon: Pencil, to: `/services/${service.id}/edit` },
    more: [
      { label: "Mute", icon: BellOff, onClick: () => {} },
      { label: "Delete", icon: Trash2, tone: "danger", onClick: () => {} },
    ],
  }),
};

/** Status, name, six facts and actions: more than most screens can hold. */
const nineColumns: ListColumns<Service> = {
  ...columns,
  facts: [
    ...(columns.facts ?? []),
    { id: "checks", header: "Health checks", priority: "medium", card: false, numeric: true, cell: (service) => service.checks },
    { id: "region", header: "Region", priority: "low", card: false, cell: (service) => service.region },
    { id: "owner", header: "Contact", priority: "low", card: false, width: "10rem", cell: (service) => service.owner },
  ],
};

export const Default: Story = {
  render: () => (
    <DataTable data={services} columns={columns} noun={noun} getRowId={(service) => service.id} />
  ),
};

/**
 * The same nine columns in a list of a given width, whatever the screen is. The
 * Storybook check fails when any of them scrolls sideways.
 */
const atWidth = ({ width, data = longNames }: { width: number; data?: Service[] }): Story => ({
  ...(width > 320 && { parameters: { widerThanPhone: `The list is ${width}px wide on every screen.` } }),
  render: () => (
    <div style={{ width, maxWidth: "none" }}>
      <DataTable data={data} columns={nineColumns} noun={noun} getRowId={(service) => service.id} />
    </div>
  ),
});

/** Every column: the content of a 1440px screen. */
export const NineColumnsAt1376: Story = atWidth({ width: 1376 });
/** The low-priority columns are gone, the actions are not. */
export const NineColumnsAt960: Story = atWidth({ width: 960 });
/** Cards side by side: a tablet, also with the menu open. */
export const NineColumnsAt704: Story = atWidth({ width: 704 });
export const NineColumnsAt480: Story = atWidth({ width: 480 });
export const NineColumnsAt256: Story = atWidth({ width: 256 });

/** One row: nothing to sort. */
export const OneRow: Story = {
  render: () => (
    <DataTable
      data={services.slice(0, 1)}
      columns={columns}
      noun={noun}
      getRowId={(service) => service.id}
    />
  ),
};

export const ManyRows: Story = {
  render: () => (
    <DataTable
      data={Array.from({ length: 60 }, (_, index) => ({
        ...(services[index % services.length] ?? services[0]),
        id: String(index),
        name: `service-${index + 1}`,
      }))}
      columns={columns}
      noun={noun}
      getRowId={(service) => service.id}
    />
  ),
};

/** Without a row there is nothing to search or filter, so the row above is gone. */
export const Empty: Story = {
  render: () => (
    <DataTable
      data={[]}
      columns={columns}
      noun={noun}
      getRowId={(service: Service) => service.id}
      emptyState={
        <ListEmptyState
          resource="services"
          description="Services are what your health checks watch."
          actions={<Button>New service</Button>}
        />
      }
    />
  ),
};

/** What could bring rows back stays: the view switch and "Show resolved". */
export const EmptyWithAWayToMore: Story = {
  render: () => (
    <DataTable
      data={[]}
      columns={columns}
      noun={noun}
      getRowId={(service: Service) => service.id}
      view={{
        ariaLabel: "Which services to show",
        options: [
          { value: "mine", label: "My teams", count: 0 },
          { value: "all", label: "All", count: 12 },
        ],
        value: "mine",
        onValueChange: () => {},
      }}
      filterExtras={
        <Label className="flex items-center gap-2 text-sm font-normal">
          <Checkbox checked={false} onCheckedChange={() => {}} />
          Show retired
        </Label>
      }
      emptyState={<ListEmptyState resource="services in your teams" />}
    />
  ),
};

/** A filter that matches nothing: never "yet", always a way back. */
export const NoResults: Story = {
  render: function NoResultsStory(): ReactElement {
    const [filters, setFilters] = useState<DataTableFilterState>({
      query: "warehouse",
      facets: {},
    });
    return (
      <DataTable
        data={services}
        columns={columns}
        noun={noun}
        getRowId={(service) => service.id}
        filters={filters}
        onFiltersChange={setFilters}
        noResultsHint="Retired services are hidden."
      />
    );
  },
};

type View = "open" | "closed" | "all";

/** The view switch is the first control above the table, never in the page header. */
export const WithViewSwitch: Story = {
  render: function ViewStory(): ReactElement {
    const [view, setView] = useState<View>("open");
    return (
      <DataTable
        data={view === "all" ? services : services.filter((s) => (s.status === "up") === (view === "closed"))}
        columns={columns}
        noun={noun}
        getRowId={(service) => service.id}
        view={{
          ariaLabel: "Which services to show",
          options: [
            { value: "open", label: "Need attention", count: 2 },
            { value: "closed", label: "Up", count: 3 },
            { value: "all", label: "All", count: 5 },
          ],
          value: view,
          onValueChange: setView,
        }}
      />
    );
  },
};

/** "Select all" is in the header of the table and above the cards. */
export const WithSelection: Story = {
  render: function SelectionStory(): ReactElement {
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set(["2"]));
    return (
      <DataTable
        data={services}
        columns={columns}
        noun={noun}
        getRowId={(service) => service.id}
        selection={{ selected, onSelectedChange: setSelected, canSelect: (service) => service.id !== "3" }}
      />
    );
  },
};

/** Badge, description, a row without rights and one that is locked. */
export const RowDetails: Story = {
  render: () => (
    <DataTable
      data={services.slice(0, 3)}
      columns={{
        ...columns,
        name: {
          text: (service) => service.name,
          description: (service) => `Runs in ${service.region}`,
          badge: (service) => (service.id === "2" ? <Badge size="sm">Managed in Git</Badge> : null),
        },
        actions: (service) =>
          service.id === "1"
            ? undefined
            : {
                primary: {
                  label: "Edit",
                  icon: Pencil,
                  onClick: () => {},
                  disabledReason: service.id === "2" ? "Managed in Git" : undefined,
                },
                more: [
                  {
                    label: "Delete",
                    icon: Trash2,
                    tone: "danger",
                    onClick: () => {},
                    disabledReason: service.id === "2" ? "Managed in Git" : undefined,
                  },
                ],
              },
      }}
      noun={noun}
      getRowId={(service) => service.id}
      onRowClick={() => {}}
    />
  ),
};

/** Fills a card without padding: no second panel, and the controls keep their distance. */
export const InsideACard: Story = {
  render: () => (
    <Card className="p-0">
      <div className="flex items-center justify-between border-b border-border p-4 font-semibold">
        Services
      </div>
      <DataTable
        data={services}
        columns={columns}
        noun={noun}
        getRowId={(service) => service.id}
        surface="flush"
        toolbar={
          <Button size="sm">
            <Plus className="size-4" />
            Add service
          </Button>
        }
      />
    </Card>
  ),
};

/** Inside a section with padding: search bar, rows and cards line up with the section. */
export const InsideASection: Story = {
  render: () => (
    <SettingsSection id="services" title="Services" description="What we watch.">
      <DataTable
        data={services}
        columns={columns}
        noun={noun}
        getRowId={(service) => service.id}
        surface={false}
      />
    </SettingsSection>
  ),
};

export const InsideASectionPhone: Story = {
  ...InsideASection,
  globals: { viewport: { value: "phone" } },
};

/**
 * The bar on its own, for a list surface that is not a table - a card grid, a
 * grouped browse view - so it filters identically to one.
 *
 * These facets are `DataTableFacetControl`s: controls with no row accessor,
 * because this surface's matching is multi-valued (a service carries several
 * tags) and spans two row types. The surface reads the selections back and
 * applies them itself. `Health` is disabled to show a dimension whose data
 * source is not installed - present, with a reason, rather than absent.
 * `children` carries the density toggle, which is a view control, not a filter.
 */
const browseControls: DataTableFacetControl[] = [
  {
    id: "team",
    label: "Team",
    options: [
      { value: "Platform", label: "Platform" },
      { value: "Payments", label: "Payments" },
    ],
  },
  {
    id: "health",
    label: "Health",
    disabled: true,
    disabledReason:
      "Health filtering becomes available once a health source is installed",
    options: [
      { value: "healthy", label: "Healthy" },
      { value: "degraded", label: "Degraded" },
    ],
  },
];

export const StandaloneFilterBar: Story = {
  render: function StandaloneFilterBarStory(): ReactElement {
    const [filters, setFilters] = useState<DataTableFilterState>(
      EMPTY_TABLE_FILTERS,
    );
    const team = selectedFacetValue(filters, "team");
    const visible = services.filter(
      (service) =>
        (!isFacetConstrained(team) || service.team === team) &&
        service.name.toLowerCase().includes(filters.query.toLowerCase()),
    );
    return (
      <div className="max-w-4xl space-y-3">
        <DataTableFilterBar
          filters={filters}
          onFiltersChange={setFilters}
          facets={browseControls}
          noun={{ singular: "service", plural: "services" }}
          onClear={() => setFilters(EMPTY_TABLE_FILTERS)}
        >
          <Tabs
            items={[
              { id: "comfortable", label: "Comfortable" },
              { id: "compact", label: "Compact" },
            ]}
            value="comfortable"
            onValueChange={() => {}}
            className="md:w-auto"
          />
        </DataTableFilterBar>
        <div className="flex flex-col gap-2">
          {visible.map((service) => (
            <Card key={service.id} className="p-3">
              <p className="font-medium">{service.name}</p>
              <p className="text-sm text-muted-foreground">{service.team}</p>
            </Card>
          ))}
        </div>
      </div>
    );
  },
};

const manyTypes: DataTableFacetControl[] = [
  {
    id: "type",
    label: "Type",
    kind: "search",
    options: ["DNS record", "PostgreSQL", "TCP port", "Website or API (Elasticsearch)", "Website or API (HTTP)"].map(
      (label) => ({ value: label, label }),
    ),
  },
  {
    id: "rule",
    label: "Rule",
    options: [],
    disabled: true,
    disabledReason: "No rule failed in this time range.",
  },
];

/** `kind: "search"` for a long list of options, and a disabled filter that says why. */
export const SearchableFilter: Story = {
  render: function SearchableFilterStory() {
    const [filters, setFilters] = useState<DataTableFilterState>(EMPTY_TABLE_FILTERS);
    return (
      <DataTableFilterBar
        noun={{ singular: "health check", plural: "health checks" }}
        facets={manyTypes}
        filters={filters}
        onFiltersChange={setFilters}
        onClear={() => setFilters(EMPTY_TABLE_FILTERS)}
      />
    );
  },
};

/** An incident on many systems: two by name, the rest as a number. */
export const AffectedSystems: Story = {
  render: () => (
    <DataTable
      noun={{ singular: "incident", plural: "incidents" }}
      data={[
        { id: "1", title: "Checkout is slow", systems: ["Checkout API"] },
        {
          id: "2",
          title: "Network outage in one region",
          systems: ["Checkout API", "Payments", "Search", "Mail", "Reports"],
        },
      ]}
      getRowId={(row) => row.id}
      columns={{
        name: { text: (row) => row.title },
        facts: [systemsColumn({ names: (row: { systems: string[] }) => row.systems })],
      }}
    />
  ),
};
