import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, vi } from "vitest";
import { SessionStore } from "../auth/session";
import Layout from "./Layout";
import { json, renderWithProviders, signInAs } from "../test-utils";

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

async function setup() {
  vi.stubGlobal("fetch", async () => json(200, { agent_jobs: [{}, {}], next_cursor: null }));
  const store = new SessionStore();
  await signInAs(store);
  return renderWithProviders(
    <Routes>
      <Route element={<Layout />}>
        <Route path="*" element={<Where />} />
      </Route>
    </Routes>,
    { store, route: "/tasks" },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("Ctrl+K opens the palette, typing filters it, Enter runs the command", async () => {
  await setup();
  await userEvent.keyboard("{Control>}k{/Control}");
  const box = await screen.findByRole("combobox", { name: "Command" });
  await userEvent.type(box, "approv");
  expect(screen.getAllByRole("option")).toHaveLength(1);
  await userEvent.keyboard("{Enter}");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByTestId("where")).toHaveTextContent("/approvals");
});

test("Escape closes the palette", async () => {
  await setup();
  await userEvent.keyboard("{Control>}k{/Control}");
  await screen.findByRole("dialog", { name: "Command palette" });
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("g then a goes to approvals, c opens quick add", async () => {
  await setup();
  await userEvent.keyboard("ga");
  expect(screen.getByTestId("where")).toHaveTextContent("/approvals");
  await userEvent.keyboard("c");
  expect(screen.getByTestId("where")).toHaveTextContent("/tasks?new=1");
});

test("the approvals link carries a count and the rail collapses and remembers it", async () => {
  await setup();
  expect(await screen.findByTitle("2 waiting")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
  expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
  expect(localStorage.getItem("taskify.rail")).toBe("1");
});

test("the menu button opens the rail as a panel, and Escape closes it with focus back on the button", async () => {
  await setup();
  const button = screen.getByRole("button", { name: "Open the menu" });
  expect(button).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("link", { name: /Tasks/ })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(button).toHaveFocus();
});

test("the rail shows the user, and the tenant and role on a second line", async () => {
  await setup();
  const foot = screen.getByText(/usr_bob \(tenant_acme, member\)/).closest(".rail-foot")!;
  expect(foot.querySelector(".who-meta")).toHaveTextContent("tenant_acme · member");
});
