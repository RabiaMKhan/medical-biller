"use client";

import { Search, UserSearch } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SEX_LABELS } from "@/lib/codes";
import type { PatientSearchRow } from "@/lib/data/patients";
import { ageInYears } from "@/lib/dates";
import { formatDateOnly, formatDateTime, formatPatientName } from "@/lib/format";
import { searchPatientsAction } from "./actions";

type Results = { patients: PatientSearchRow[]; hasMore: boolean };

/**
 * The search text is PHI (names, dates of birth), so it goes to the server in the
 * POST body of a server action, never in the URL. URLs end up in browser history,
 * server logs and Referer headers.
 */
export function PatientSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      const result = await searchPatientsAction(query);
      if (result.ok) {
        setResults(result.data);
        setError(null);
      } else {
        setResults(null);
        setError(result.error);
      }
    });
  }

  return (
    <div className="grid gap-4">
      <form role="search" onSubmit={onSubmit} className="grid max-w-3xl gap-2">
        <label htmlFor="patient-search" className="sr-only">
          Search patients
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="patient-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="MRN, account number, name, or DOB (MM/DD/YYYY)"
              autoComplete="off"
              spellCheck={false}
              maxLength={100}
              autoFocus
              className="h-10 pl-9"
            />
          </div>
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? "Searching…" : "Search"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Combine terms to narrow it down, for example <span className="font-mono">smith 03/14/1980</span>. Every
          search is recorded in the audit log.
        </p>
      </form>

      {!results && !error && (
        <div className="grid max-w-3xl justify-items-center gap-2 rounded-lg border border-dashed bg-card px-6 py-12 text-center">
          <span className="grid size-11 place-items-center rounded-full bg-primary/10 text-primary">
            <UserSearch className="size-5" aria-hidden />
          </span>
          <p className="mt-1 font-medium">Find a patient</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Patients aren&apos;t listed until you search, so staff only open the records they need
            (HIPAA&apos;s &ldquo;minimum necessary&rdquo; rule).
          </p>
        </div>
      )}

      {error && (
        <Alert variant="destructive" className="max-w-2xl">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {results && (
        <div className="grid gap-2">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {results.patients.length === 0
              ? "No patients match. Check the spelling, or register a new patient."
              : results.hasMore
                ? `Showing the first ${results.patients.length} matches. Add a date of birth to narrow the search.`
                : `${results.patients.length} ${results.patients.length === 1 ? "match" : "matches"}`}
          </p>
          {results.patients.length > 0 && (
            <div className="min-w-0 overflow-hidden rounded-lg border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Patient</TableHead>
                    <TableHead>MRN</TableHead>
                    <TableHead>Date of birth</TableHead>
                    <TableHead>Sex</TableHead>
                    <TableHead>City</TableHead>
                    <TableHead>Last visit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.patients.map((patient) => (
                    <TableRow key={patient.id}>
                      <TableCell className="font-medium">
                        <Link href={`/patients/${patient.id}`} prefetch={false} className="hover:underline">
                          {formatPatientName(patient)}
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs">{patient.mrn}</TableCell>
                      <TableCell>
                        {formatDateOnly(patient.dateOfBirth)}{" "}
                        <span className="text-muted-foreground">({ageInYears(patient.dateOfBirth)} y)</span>
                      </TableCell>
                      <TableCell>{SEX_LABELS[patient.sex]}</TableCell>
                      <TableCell>
                        {patient.city}, {patient.state}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {patient.lastVisitAt ? formatDateTime(patient.lastVisitAt) : "None"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
