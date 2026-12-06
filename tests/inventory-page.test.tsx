/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InventoryPage } from "../src/components/inventory-page";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/lib/client/request", () => ({
  request: requestMock,
}));

const farmId = "11111111-1111-4111-8111-111111111111";
const itemId = "22222222-2222-4222-8222-222222222222";

const inventoryItem = {
  item_id: itemId,
  name: "Starter feed",
  category: "feed",
  unit: "kg",
  balance: 100,
  status: "OK",
  is_active: true,
  lots: [],
};

const adjustmentRequest = {
  id: "33333333-3333-4333-8333-333333333333",
  item_id: itemId,
  request_type: "usage" as const,
  request_date: "2026-11-28",
  quantity: 5,
  reason: "Daily feed issue",
  requested_by: "44444444-4444-4444-8444-444444444444",
  status: "pending" as const,
  can_decide: true,
  decision_note: null,
  created_at: "2026-11-28T10:00:00Z",
  inventory_items: { name: "Starter feed", unit: "kg" },
};

beforeEach(() => {
  requestMock.mockReset();
  requestMock.mockImplementation((url: string, options?: { method?: string }) => {
    if (url.startsWith("/api/inventory?")) {
      return Promise.resolve({ data: [inventoryItem] });
    }
    if (url.startsWith("/api/stock-movements?")) {
      return Promise.resolve({ data: [] });
    }
    if (url.startsWith("/api/inventory-adjustment-requests?")) {
      return Promise.resolve({ data: [adjustmentRequest] });
    }
    if (url === "/api/stock-movements" && options?.method === "POST") {
      return Promise.resolve({ data: { id: "55555555-5555-4555-8555-555555555555" } });
    }
    if (url === "/api/inventory-adjustment-requests" && options?.method === "POST") {
      return Promise.resolve({ data: { id: adjustmentRequest.id } });
    }
    return Promise.resolve({ data: adjustmentRequest });
  });
});

afterEach(() => cleanup());

describe("inventory adjustment workflow", () => {
  it("lets an Inventory Officer request a movement without exposing approval controls", async () => {
    render(<InventoryPage farmId={farmId} canManage={false} canRequest canApprove={false} />);

    expect(await screen.findByRole("button", { name: "Submit for approval" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();

    fireEvent.change(screen.getByLabelText("Inventory item"), { target: { value: itemId } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2.5" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Feed issued to house" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      const call = requestMock.mock.calls.find(([url, options]) =>
        url === "/api/inventory-adjustment-requests" && options?.method === "POST");
      expect(call).toBeTruthy();
      expect(JSON.parse(call?.[1]?.body as string)).toMatchObject({
        farmId,
        itemId,
        requestType: "usage",
        quantity: 2.5,
        reason: "Feed issued to house",
      });
      expect(JSON.parse(call?.[1]?.body as string).requestKey).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    });
  });

  it("shows approvals only for other members' requests to authorized approvers", async () => {
    render(<InventoryPage farmId={farmId} canManage={false} canRequest={false} canApprove />);

    expect(await screen.findByRole("button", { name: "Approve" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();

    requestMock.mockImplementation((url: string) => {
      if (url.startsWith("/api/inventory?")) return Promise.resolve({ data: [inventoryItem] });
      if (url.startsWith("/api/inventory-adjustment-requests?")) {
        return Promise.resolve({
          data: [{ ...adjustmentRequest, can_decide: false, requested_by: "current-user" }],
        });
      }
      return Promise.resolve({ data: adjustmentRequest });
    });
    cleanup();
    render(<InventoryPage farmId={farmId} canManage={false} canRequest canApprove />);

    expect(await screen.findByText("Daily feed issue")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("lets an inventory manager record an idempotent stock issue", async () => {
    render(<InventoryPage farmId={farmId} canManage canRequest={false} canApprove={false} />);

    fireEvent.change(await screen.findByLabelText("Inventory item"), { target: { value: itemId } });
    fireEvent.change(screen.getByLabelText("Movement type"), { target: { value: "issue" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "2.5" } });
    fireEvent.change(screen.getByLabelText("Destination / house"), { target: { value: "House 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Record movement" }));

    await waitFor(() => {
      const call = requestMock.mock.calls.find(([url, options]) =>
        url === "/api/stock-movements" && options?.method === "POST");
      expect(call).toBeTruthy();
      expect(JSON.parse(call?.[1]?.body as string)).toMatchObject({
        farmId,
        itemId,
        movementType: "issue",
        quantity: 2.5,
        destination: "House 1",
      });
      expect(JSON.parse(call?.[1]?.body as string).requestKey).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    });
  });

  it("requires medicine issues to identify a lot while only receipts require expiry", async () => {
    const medicineItem = {
      ...inventoryItem,
      item_id: "66666666-6666-4666-8666-666666666666",
      name: "Vaccine",
      category: "medicine_vaccine",
      lots: [{ lot_number: "LOT-1", expiry_date: "2027-01-01", balance: 8 }],
    };
    requestMock.mockImplementation((url: string) => {
      if (url.startsWith("/api/inventory?")) return Promise.resolve({ data: [medicineItem] });
      if (url.startsWith("/api/stock-movements?")) return Promise.resolve({ data: [] });
      return Promise.resolve({ data: [] });
    });

    render(<InventoryPage farmId={farmId} canManage canRequest={false} canApprove={false} />);
    fireEvent.change(await screen.findByLabelText("Inventory item"), {
      target: { value: medicineItem.item_id },
    });
    expect((screen.getByLabelText(/lot number/i) as HTMLInputElement).required).toBe(true);
    expect((screen.getByLabelText(/expiry date/i) as HTMLInputElement).required).toBe(true);

    fireEvent.change(screen.getByLabelText("Movement type"), { target: { value: "issue" } });
    expect((screen.getByLabelText(/lot number/i) as HTMLInputElement).required).toBe(true);
    expect((screen.getByLabelText(/expiry date/i) as HTMLInputElement).required).toBe(false);
  });
});
