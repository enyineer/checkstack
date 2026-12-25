import type { Meta, StoryObj } from "@storybook/react";
import { useState } from "react";
import { Pagination } from "../src/components/Pagination";

const meta: Meta<typeof Pagination> = {
  title: "Components/Navigation/Pagination",
  component: Pagination,
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Pagination>;

const Demo = ({ initialPage = 1 }: { initialPage?: number }) => {
  const [page, setPage] = useState(initialPage);
  const [limit, setLimit] = useState(20);
  return (
    <Pagination
      page={page}
      totalPages={12}
      onPageChange={setPage}
      total={234}
      limit={limit}
      onPageSizeChange={setLimit}
      noun={{ singular: "incident", plural: "incidents" }}
      showPageSize
      showTotal
    />
  );
};

/** 20 is not one of the offered sizes and still shows. */
export const Default: Story = { render: () => <Demo /> };

/** A page in the middle: the longest row of numbers. */
export const MiddlePage: Story = { render: () => <Demo initialPage={6} /> };

/** A phone: "Page 6 of 12" between the arrows, the numbers do not fit. */
export const Phone: Story = {
  globals: { viewport: { value: "phone" } },
  render: () => <Demo initialPage={6} />,
};
