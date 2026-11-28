/* @vitest-environment jsdom */

import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardMobileNavigation } from "@/components/dashboards/navigation";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

afterEach(cleanup);

describe("dashboard mobile navigation", () => {
  it("renders the supplied role-appropriate tabs and forwards navigation", () => {
    const onChange = vi.fn();
    render(
      <DashboardMobileNavigation
        tab="daily"
        batchCount={2}
        items={[
          { id: "daily", label: "Daily", icon: "daily" },
          { id: "batches", label: "Batches", icon: "batch" },
          { id: "inventory", label: "Inventory", icon: "feed" },
        ]}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole("navigation", { name: "Mobile navigation" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Daily" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inventory" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Revenue" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Batches" }));
    expect(onChange).toHaveBeenCalledWith("batches");
  });
});
