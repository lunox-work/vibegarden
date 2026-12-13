import assert from "node:assert/strict";
import { test } from "node:test";
import { captionFilter, webVtt } from "../src/captions.mjs";
import { stepText } from "../src/tests/index.mjs";

test("captions mask values from secret fields and later mentions of them", () => {
  const fields = ["Password", "accessToken", "OTP", "API_KEY", "PIN 1", "One-time code", "Recovery code", "2FA code"];
  const secretFills = fields.map((label, i) => ({ fill: { label }, value: `value-${i}.*` }));
  const mask = captionFilter(secretFills);
  for (const step of secretFills) {
    assert.equal(stepText(step), `Fill ${step.fill.label} with “••••”`);
    assert.equal(mask(`The value “${step.value}” shows`), "The value “••••” shows");
  }
  assert.equal(stepText({ fill: { placeholder: "Confirm password" }, value: { repeat: "a", times: 41 } }), "Fill Confirm password with “••••”");
  assert.equal(stepText({ select: { name: "Private key", role: "combobox" }, value: "select-example" }), "Choose “••••” in Private key");
  assert.equal(stepText({ fill: { label: "Keyboard shortcut" }, value: "A" }), "Fill Keyboard shortcut with “A”");
  assert.equal(mask("The button “Save” is greyed out"), "The button “Save” is greyed out");
  assert.equal(captionFilter([{ fill: { label: "PIN" }, value: "5" }])("Wait 50 ms for PIN “5”"), "Wait 50 ms for PIN “••••”");
});

test("WebVTT is timed from the recording and includes steps and checks in order", () => {
  const steps = [{ at: 120, ms: 200, text: "Go to /items" }, { at: 730, ms: 240, text: "Click <Keep> & save\nnow" }];
  const checks = [{ at: 1010, ms: 30, text: "The dialog shows" }, { text: "The page opens" }];
  assert.equal(webVtt(steps, checks), [
    "WEBVTT", "",
    "1", "00:00:00.120 --> 00:00:00.730", "Go to /items", "",
    "2", "00:00:00.730 --> 00:00:01.010", "Click &lt;Keep&gt; &amp; save now", "",
    "3", "00:00:01.010 --> 00:00:01.040", "The dialog shows", "",
    "4", "00:00:01.040 --> 00:00:02.040", "Didn't run: The page opens", "", "",
  ].join("\n"));
});
