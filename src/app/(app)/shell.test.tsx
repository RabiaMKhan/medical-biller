import { render, screen } from "@testing-library/react";
import { navFor } from "@/lib/nav";
import { parseTheme } from "@/lib/theme";
import { PageTrail } from "./page-trail";
import { initials } from "./user-menu";

let mockPathname = "/claims";
jest.mock("next/navigation", () => ({ usePathname: () => mockPathname }));

describe("PageTrail", () => {
  it("shows the menu section and the current page", () => {
    mockPathname = "/claims";
    render(<PageTrail items={navFor("biller")} />);

    expect(screen.getByText("Work")).toBeInTheDocument();
    expect(screen.getByText("Claims")).toHaveAttribute("aria-current", "page");
  });

  it("links back to the list from a record, without showing the record's id", () => {
    mockPathname = "/claims/01a2177d-2ef7-7178-8d3b-097b0104c9a8";
    render(<PageTrail items={navFor("biller")} />);

    expect(screen.getByRole("link", { name: "Claims" })).toHaveAttribute("href", "/claims");
    expect(screen.getByText("Details")).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText(/01a2177d/)).not.toBeInTheDocument();
  });

  it("picks the longest matching menu item and names edit pages", () => {
    mockPathname = "/admin/users/new";
    render(<PageTrail items={navFor("admin")} />);

    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Users" })).toHaveAttribute("href", "/admin/users");
    expect(screen.getByText("New")).toBeInTheDocument();
  });

  it("renders nothing on a page that isn't in the role's menu", () => {
    mockPathname = "/account/mfa";
    const { container } = render(<PageTrail items={navFor("biller")} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("initials", () => {
  it.each([
    ["Priya Shah", "PS"],
    ["Daniel  James Brooks", "DB"],
    ["madonna", "M"],
    ["  ", "?"],
  ])("%j → %s", (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});

describe("parseTheme", () => {
  it("only accepts dark; anything else is light", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme(undefined)).toBe("light");
    expect(parseTheme("<script>")).toBe("light");
  });
});
