import { render, screen } from "@testing-library/react";
import { navFor } from "@/lib/nav";
import { SidebarNav } from "./sidebar-nav";

jest.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

describe("SidebarNav", () => {
  it("shows a Biller the work menus but no admin or audit menus", () => {
    render(<SidebarNav items={navFor("biller")} />);

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Claims")).toBeInTheDocument();
    expect(screen.getByText("Denials")).toBeInTheDocument();
    expect(screen.queryByText("Audit log")).not.toBeInTheDocument();
    expect(screen.queryByText("Users")).not.toBeInTheDocument();
  });

  it("shows the System Admin only admin menus, with no patient menus", () => {
    render(<SidebarNav items={navFor("admin")} />);

    expect(screen.getByText("Users")).toBeInTheDocument();
    expect(screen.getByText("Charge master")).toBeInTheDocument();
    expect(screen.queryByText("Patients")).not.toBeInTheDocument();
    expect(screen.queryByText("Encounters")).not.toBeInTheDocument();
  });

  it("renders pages that aren't built yet as disabled, not as links", () => {
    render(<SidebarNav items={navFor("compliance_auditor")} />);

    expect(screen.getByText("Audit log").closest("[aria-disabled]")).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("link", { name: /Audit log/ })).not.toBeInTheDocument();
  });
});
