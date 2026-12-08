/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationsPage } from "@/components/notifications-page";
import type { FarmNotification } from "@/lib/notifications/use-notifications";

const lateRecordNotification: FarmNotification = {
  id: "notification-late-record",
  notification_type: "daily",
  title: "Late daily record submitted",
  message: "Amina submitted a late daily record for batch KAM-2026-03 on 2026-12-08.",
  href: "/app?tab=daily",
  details: {
    kind: "late_daily_record",
    batchId: "batch-03",
    batchCode: "KAM-2026-03",
    batchType: "Broiler",
    house: "House 3",
    recordDate: "2026-12-08",
    recordedBy: "Amina Kamau",
    recordedByUserId: "user-01",
    submittedAt: "2026-12-08T17:10:00.000Z",
    dueAt: "2026-12-08T15:00:00.000Z",
    graceEndsAt: "2026-12-08T16:00:00.000Z",
    timezone: "Africa/Nairobi",
  },
  created_at: "2026-12-08T17:10:00.000Z",
  read_at: null,
};

afterEach(cleanup);

describe("notification detail page", () => {
  it("shows who recorded the late entry and its batch and timing details", async () => {
    const onOpen = vi.fn().mockResolvedValue(undefined);
    render(
      <NotificationsPage
        items={[lateRecordNotification]}
        unreadCount={1}
        loading={false}
        error=""
        onRefresh={vi.fn().mockResolvedValue(undefined)}
        onMarkRead={vi.fn().mockResolvedValue(undefined)}
        onMarkAllRead={vi.fn().mockResolvedValue(undefined)}
        onOpen={onOpen}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Late daily record submitted" }));

    expect(await screen.findByRole("heading", { name: "Late daily record submitted" })).toBeTruthy();
    expect(screen.getByText("KAM-2026-03 · Broiler · House 3")).toBeTruthy();
    expect(screen.getByText("Amina Kamau")).toBeTruthy();
    expect(screen.getByText("Record details")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open related records" }).getAttribute("href")).toBe("/app?tab=daily");
    expect(onOpen).toHaveBeenCalledWith(lateRecordNotification);
  });

  it("returns from the detail view to the notification list", async () => {
    render(
      <NotificationsPage
        items={[lateRecordNotification]}
        unreadCount={1}
        loading={false}
        error=""
        onRefresh={vi.fn().mockResolvedValue(undefined)}
        onMarkRead={vi.fn().mockResolvedValue(undefined)}
        onMarkAllRead={vi.fn().mockResolvedValue(undefined)}
        onOpen={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open Late daily record submitted" }));
    fireEvent.click(await screen.findByRole("button", { name: "Back to notifications" }));

    expect(screen.getByRole("button", { name: "Open Late daily record submitted" })).toBeTruthy();
  });
});
