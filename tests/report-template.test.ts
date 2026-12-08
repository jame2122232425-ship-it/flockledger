/* @vitest-environment jsdom */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

describe("formatted farm report", () => {
  it("invokes the browser print dialog from the print/export button", async () => {
    const template = await readFile(
      join(process.cwd(), "reports", "farm_report_template.html"),
      "utf8",
    );
    const printHandler = template.match(
      /printButton\.addEventListener\('click', \(\) => window\.print\(\)\);/,
    )?.[0];
    if (!printHandler) throw new Error("Print/export button handler is missing.");

    const print = vi.fn();
    document.body.innerHTML = '<button type="button" id="printReport">Print / Export PDF</button>';
    window.print = print;
    const printButton = document.getElementById("printReport");
    new Function("printButton", printHandler)(printButton);
    document.getElementById("printReport")?.click();
    expect(print).toHaveBeenCalledOnce();
  });

  it("allows the sandboxed report page to open the browser print dialog", async () => {
    const route = await readFile(
      join(
        process.cwd(),
        "src",
        "app",
        "api",
        "farms",
        "[farmId]",
        "reports",
        "[reportId]",
        "template",
        "route.ts",
      ),
      "utf8",
    );

    expect(route).toContain("sandbox allow-scripts allow-modals");
  });
});
