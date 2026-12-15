import { test, expect, signInThroughUi, enrolledMember } from "../support/fixtures.js";
import { inviteMember } from "../support/api.js";

test("a suggested question sends on a click and leaves the composer empty", async ({
  page,
  operator,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const member = await enrolledMember(
    await inviteMember(operator.token, {
      email: "suggest.operator@example.test",
      name: "Suggest Operator",
      password: "suggest-operator-test-only-2207",
      role: "admin",
    }),
  );
  await signInThroughUi(page, member);
  await page.addStyleTag({ content: "nextjs-portal { display: none; }" });
  await page.getByRole("link", { name: "Ask your data" }).click();
  await page.waitForURL(/\/ask/);
  const suggestions = page.getByRole("group", { name: "Suggested questions" });
  await expect(suggestions.getByRole("heading", { level: 3 })).toHaveText([
    "Requests",
    "Errors",
    "Providers and networks",
    "Transactions",
  ]);
  await expect(suggestions.getByRole("button")).toHaveCount(17);
  // What it can do comes first, a suggested question like the rest.
  await expect(suggestions.getByRole("button").first()).toHaveText("What can you do?");
  await page.mouse.move(640, 300);
  await page.screenshot({ path: testInfo.outputPath("ask-empty.png"), animations: "disabled" });

  const question = "Which chains had failed requests today?";
  await suggestions.getByRole("button", { name: question }).click();
  // The click is the send: the question shows as the turn's heading at once.
  await expect(page.locator(".ask-question").filter({ hasText: question })).toBeVisible();
  await expect(suggestions).toHaveCount(0);
  await expect(page.getByLabel("Ask a question")).toHaveValue("");
  await expect(page.locator(".ask-processing")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("ask-live.png"), animations: "disabled" });
  await expect(page.getByRole("article", { name: "Answer" }).locator(".ask-md table")).toBeVisible({
    timeout: 20_000,
  });
  await page.mouse.move(640, 400);
  await page.screenshot({ path: testInfo.outputPath("ask-answer.png"), animations: "disabled" });
});

test("What can you do? is offered on a new chat and in a running one, and names what is connected", async ({
  page,
  operator,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const member = await enrolledMember(
    await inviteMember(operator.token, {
      email: "able.operator@example.test",
      name: "Able Operator",
      password: "able-operator-test-only-2207",
      role: "admin",
    }),
  );
  await signInThroughUi(page, member);
  await page.addStyleTag({ content: "nextjs-portal { display: none; }" });
  await page.getByRole("link", { name: "Ask your data" }).click();
  await page.waitForURL(/\/ask/);
  const option = page.getByRole("button", { name: "What can you do?" });
  // One option at a time: beside the questions on a new chat, under the composer after.
  await expect(option).toHaveCount(1);
  await option.click();
  const answer = page.getByRole("article", { name: "Answer" });
  await expect(answer).toContainText("Which provider returned the most errors", {
    timeout: 20_000,
  });
  await expect(answer).toContainText("what a router error code means");
  // The demo connection has no status source: nothing it would answer is offered.
  await expect(answer).toContainText("Not connected here: the providers' status pages");
  await expect(answer).not.toContainText("report an incident");
  await expect(option).toHaveCount(1);
  await expect(option).toBeEnabled();
  await page.mouse.move(640, 300);
  await page.screenshot({ path: testInfo.outputPath("ask-able.png"), animations: "disabled" });

  await page.getByLabel("Ask a question").fill("a draft to keep");
  await option.click();
  await expect(page.locator(".ask-question").filter({ hasText: "What can you do?" })).toHaveCount(
    2,
  );
  await expect(page.getByLabel("Ask a question")).toHaveValue("a draft to keep");
  await expect(answer).toHaveCount(2, { timeout: 20_000 });
});

test("the questions stack in one column on a phone, with nothing cut off", async ({
  page,
  operator,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const member = await enrolledMember(
    await inviteMember(operator.token, {
      email: "phone.operator@example.test",
      name: "Phone Operator",
      password: "phone-operator-test-only-2207",
      role: "admin",
    }),
  );
  await signInThroughUi(page, member);
  await page.addStyleTag({ content: "nextjs-portal { display: none; }" });
  await page.goto("/ask");
  const suggestions = page.getByRole("group", { name: "Suggested questions" });
  await expect(suggestions).toBeVisible();
  // A new chat opens at its start: what Ask answers and the option to ask it.
  const transcript = page.getByLabel("Conversation", { exact: true });
  const option = page.getByRole("button", { name: "What can you do?" });
  await expect(option).toBeEnabled();
  expect(await transcript.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(option).toBeInViewport();
  // The keyboard opening and closing changes the height, and keeps the place.
  await page.setViewportSize({ width: 390, height: 600 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  expect(await transcript.evaluate((el) => el.scrollTop)).toBe(0);
  const lefts = await suggestions
    .getByRole("heading", { level: 3 })
    .evaluateAll((headings) => headings.map((h) => Math.round(h.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBe(1);
  expect(await transcript.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("ask-phone.png"), animations: "disabled" });

  // A question sent from far down the list shows at once, with its answer.
  const last = suggestions.getByRole("button").last();
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page.locator(".ask-question")).toBeInViewport();
  await expect(page.getByRole("article", { name: "Answer" })).toBeInViewport({ timeout: 20_000 });
  // The option under the composer is one line of text, whole and tappable.
  await expect(option).toBeInViewport({ ratio: 1 });
  expect((await option.boundingBox())!.height).toBeLessThan(32);
  await page.screenshot({
    path: testInfo.outputPath("ask-phone-answer.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(option).toBeInViewport();
});
