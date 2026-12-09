import type { Meta, StoryObj } from "@storybook/react";
import { StatusBadge } from "../src/components/status/StatusBadge";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "../src/components/Table";

const meta: Meta = {
  title: "Components/Data/Table",
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <div className="max-w-2xl">
      <Table>
        <TableCaption>Recent health checks</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Strategy</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Latency</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>api.checkstack.io</TableCell>
            <TableCell>HTTP probe</TableCell>
            <TableCell><StatusBadge status="up" label="Healthy" /></TableCell>
            <TableCell className="text-right">42 ms</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>db-primary</TableCell>
            <TableCell>TCP probe</TableCell>
            <TableCell><StatusBadge status="degraded" label="Degraded" /></TableCell>
            <TableCell className="text-right">340 ms</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>cache</TableCell>
            <TableCell>HTTP probe</TableCell>
            <TableCell><StatusBadge status="down" label="Down" /></TableCell>
            <TableCell className="text-right">—</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>
  ),
};

export const WithFooter: Story = {
  name: "With footer (totals)",
  render: () => (
    <div className="max-w-2xl">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Region</TableHead>
            <TableHead className="text-right">Checks</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>eu-west</TableCell>
            <TableCell className="text-right">24</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>us-east</TableCell>
            <TableCell className="text-right">18</TableCell>
          </TableRow>
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell className="text-right">42</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  ),
};
