import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmationDialog } from "@/components/confirmation-dialog";

describe("ConfirmationDialog", () => {
  it("can render on the server without accessing the document", () => {
    expect(renderToString(<ConfirmationDialog config={null} onClose={() => {}} />)).toBe("");
  });
});
