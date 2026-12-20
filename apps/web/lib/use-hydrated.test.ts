import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useHydrated } from "./use-hydrated";

function Probe() {
  const hydrated = useHydrated();
  return createElement("button", { disabled: !hydrated, type: "submit" }, "send");
}

describe("useHydrated", () => {
  it("در رندر اول (سرور، قبل از hydration) false است تا دکمه submit قفل بماند و فرم native رفرش نشود", () => {
    const html = renderToString(createElement(Probe));
    expect(html).toContain("disabled");
  });
});
