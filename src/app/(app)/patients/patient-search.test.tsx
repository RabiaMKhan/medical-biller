import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { searchPatientsAction } from "./actions";
import { PatientSearch } from "./patient-search";

jest.mock("./actions", () => ({ searchPatientsAction: jest.fn() }));
const search = jest.mocked(searchPatientsAction);

const row = {
  id: "0196f1c4-7d1e-7a3b-9c2d-1e2f3a4b5c6d",
  mrn: "M1000042",
  firstName: "Maria",
  middleName: "Ann",
  lastName: "Lopez",
  dateOfBirth: new Date("1980-03-14T00:00:00Z"),
  sex: "F" as const,
  city: "Springfield",
  state: "IL",
  lastVisitAt: null,
};

describe("PatientSearch", () => {
  beforeEach(() => search.mockReset());

  it("sends the search text to the server action and lists the matches", async () => {
    search.mockResolvedValue({ ok: true, data: { patients: [row], hasMore: false } });
    render(<PatientSearch />);

    await userEvent.type(screen.getByRole("textbox", { name: "Search patients" }), "lopez 03/14/1980");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(search).toHaveBeenCalledWith("lopez 03/14/1980");
    const link = await screen.findByRole("link", { name: "Lopez, Maria A." });
    // Records are opened by ID. The search text (PHI) never goes into a URL.
    expect(link).toHaveAttribute("href", `/patients/${row.id}`);
    expect(screen.getByText("03/14/1980")).toBeInTheDocument();
    expect(screen.getByText("1 match")).toBeInTheDocument();
  });

  it("shows the server's message when the search is too broad", async () => {
    search.mockResolvedValue({ ok: false, error: "Enter at least 2 letters of a name." });
    render(<PatientSearch />);

    await userEvent.type(screen.getByRole("textbox", { name: "Search patients" }), "a");
    await userEvent.click(screen.getByRole("button", { name: "Search" }));

    expect(await screen.findByText("Enter at least 2 letters of a name.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
