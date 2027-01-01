import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { chord, useHotkeys } from "./useHotkeys";

afterEach(() => {
  chord.at = 0;
});

function Keys({ onJ, onEnter }: { onJ: () => void; onEnter?: () => void }) {
  useHotkeys({ j: onJ, enter: onEnter });
  return (
    <div>
      <input aria-label="Title" />
      <textarea aria-label="Description" />
      <select aria-label="Status">
        <option>To do</option>
      </select>
      <div contentEditable suppressContentEditableWarning aria-label="Notes" role="textbox" />
      <button type="button">Save</button>
      <div data-popover>
        <button type="button">In the popover</button>
      </div>
    </div>
  );
}

describe("useHotkeys", () => {
  test("a key on the page runs its binding", async () => {
    const onJ = vi.fn();
    render(<Keys onJ={onJ} />);
    await userEvent.keyboard("j");
    expect(onJ).toHaveBeenCalledTimes(1);
  });

  test.each(["Title", "Description", "Status"])("keys do nothing while the %s field has focus", async (name) => {
    const onJ = vi.fn();
    render(<Keys onJ={onJ} />);
    screen.getByLabelText(name).focus();
    await userEvent.keyboard("j");
    expect(onJ).not.toHaveBeenCalled();
  });

  test("keys do nothing in an editable region", () => {
    const onJ = vi.fn();
    render(<Keys onJ={onJ} />);
    const notes = screen.getByRole("textbox", { name: "Notes" });
    // jsdom does not compute isContentEditable, so the test sets it.
    Object.defineProperty(notes, "isContentEditable", { value: true });
    fireEvent.keyDown(notes, { key: "j" });
    expect(onJ).not.toHaveBeenCalled();
  });

  test("keys do nothing with a modifier, inside a popover, or while a modal dialog is open", async () => {
    const onJ = vi.fn();
    const { container } = render(<Keys onJ={onJ} />);
    await userEvent.keyboard("{Control>}j{/Control}");
    screen.getByRole("button", { name: "In the popover" }).focus();
    await userEvent.keyboard("j");
    screen.getByRole("button", { name: "Save" }).focus();
    const modal = document.createElement("div");
    modal.setAttribute("aria-modal", "true");
    container.appendChild(modal);
    await userEvent.keyboard("j");
    expect(onJ).not.toHaveBeenCalled();
    modal.remove();
    await userEvent.keyboard("j");
    expect(onJ).toHaveBeenCalledTimes(1);
  });

  test("keys do nothing while the g chord waits for its second key", async () => {
    const onJ = vi.fn();
    render(<Keys onJ={onJ} />);
    chord.at = Date.now();
    await userEvent.keyboard("j");
    expect(onJ).not.toHaveBeenCalled();
    chord.at = 0;
    await userEvent.keyboard("j");
    expect(onJ).toHaveBeenCalledTimes(1);
  });

  test("Enter on a button keeps its own meaning", async () => {
    const onJ = vi.fn();
    const onEnter = vi.fn();
    render(<Keys onJ={onJ} onEnter={onEnter} />);
    screen.getByRole("button", { name: "Save" }).focus();
    await userEvent.keyboard("{Enter}");
    expect(onEnter).not.toHaveBeenCalled();
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{Enter}");
    expect(onEnter).toHaveBeenCalledTimes(1);
  });
});
