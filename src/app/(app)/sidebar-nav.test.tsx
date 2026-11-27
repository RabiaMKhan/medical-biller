import { render, screen } from "@testing-library/react";
import { navFor, type NavItem } from "@/lib/nav";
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
    const comingSoon: NavItem = { label: "Coming soon", href: "/later", icon: "reports", section: "Insights", ready: false };
    render(<SidebarNav items={[...navFor("admin"), comingSoon]} />);

    expect(screen.getByText("Coming soon").closest("[aria-disabled]")).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("link", { name: /Coming soon/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Users/ })).toHaveAttribute("href", "/admin/users");
  });

  it("gives the Compliance Auditor the audit log and reports, but no money work queues", () => {
    render(<SidebarNav items={navFor("compliance_auditor")} />);

    expect(screen.getByRole("link", { name: /Audit log/ })).toHaveAttribute("href", "/audit-log");
    expect(screen.getByRole("link", { name: /Reports/ })).toHaveAttribute("href", "/reports");
    expect(screen.queryByText("Statements")).toBeInTheDocument(); // read-only view of patient balances
    expect(screen.queryByText("Denials")).not.toBeInTheDocument();
  });
});
