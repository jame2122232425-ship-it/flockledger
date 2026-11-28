import { BottomTabs, type AppTab, type WorkspaceNavItem } from "@/components/mobile-navigation";

export function DashboardMobileNavigation({
  tab,
  batchCount,
  items,
  onChange,
}: {
  tab: AppTab;
  batchCount: number;
  items?: WorkspaceNavItem[];
  onChange: (tab: AppTab) => void;
}) {
  return (
    <BottomTabs
      tab={tab}
      batchCount={batchCount}
      items={items}
      onChange={onChange}
    />
  );
}
