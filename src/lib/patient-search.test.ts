import { parsePatientSearch } from "./patient-search";

const criteriaOf = (query: string) => {
  const result = parsePatientSearch(query);
  if (!result.ok) throw new Error(`Expected "${query}" to parse: ${result.message}`);
  return result.criteria;
};

describe("parsePatientSearch", () => {
  it("reads an MRN with or without the M prefix", () => {
    expect(criteriaOf("M1000123").mrn).toBe("M1000123");
    expect(criteriaOf("m1000123").mrn).toBe("M1000123");
    expect(criteriaOf("1000123").mrn).toBe("M1000123");
  });

  it("reads a 10-digit hospital account number", () => {
    expect(criteriaOf("4000000001").accountNumber).toBe("4000000001");
  });

  it("combines a name and a date of birth", () => {
    const criteria = criteriaOf("smith 03/14/1980");
    expect(criteria.names).toEqual(["smith"]);
    expect(criteria.dateOfBirth).toEqual(new Date("1980-03-14T00:00:00Z"));
  });

  it("accepts 'Last, First' and single-digit month and day", () => {
    expect(criteriaOf("Lopez, Maria").names).toEqual(["Lopez", "Maria"]);
    expect(criteriaOf("3/4/1980").dateOfBirth).toEqual(new Date("1980-03-04T00:00:00Z"));
  });

  it("allows a date of birth on its own", () => {
    expect(criteriaOf("1980-03-14").names).toEqual([]);
  });

  it("rejects searches that are too broad or malformed", () => {
    expect(parsePatientSearch("a").ok).toBe(false); // would list half the hospital
    expect(parsePatientSearch("   ").ok).toBe(false);
    expect(parsePatientSearch("02/30/1980").ok).toBe(false); // no such date
    expect(parsePatientSearch("<script>").ok).toBe(false);
    expect(parsePatientSearch("a b c d e").ok).toBe(false); // too many terms
  });
});
