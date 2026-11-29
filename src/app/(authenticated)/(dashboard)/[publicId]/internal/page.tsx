import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/trpc/server";

export const metadata: Metadata = {
  title: "Internal data",
};

/**
 * The internal figures are in Australian dollars. en-AU renders AUD as a bare "$", which reads
 * like US dollars next to a company that also reports in USD, so the amount is spelled "A$".
 */
const AUD = (value: number | undefined) =>
  `A$${new Intl.NumberFormat("en-AU", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value ?? 0)}`;

/**
 * The internal data page.
 *
 * captable is an internal tool, so the authoritative cap-table records and the company finance
 * state come from TWN's own stack — opsfold — rather than from this app's own database. The page
 * shows what opsfold holds: the equity valuation, the value per issued share and the holder
 * positions, all in Australian dollars.
 */
const InternalPage = async () => {
  const status = await api.internal.status();
  const finance = await api.internal.financeState();
  const stakeholders = await api.internal.stakeholders();

  if (!status.configured) {
    return (
      <div className="flex flex-col gap-y-3">
        <header>
          <h3 className="font-medium">Internal data</h3>
          <p className="text-sm text-muted-foreground">
            The internal records TWN holds for this company
          </p>
        </header>
        <Card>
          <CardHeader>
            <CardTitle>No internal stack configured</CardTitle>
            <CardDescription>
              Set OPSFOLD_URL (and OPSFOLD_MEMBER_ID) to read the internal cap-table records and
              the company finance state from opsfold. Until then this tool shows only what it holds
              itself.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const state = finance.data;

  return (
    <div className="flex flex-col gap-y-6">
      <header>
        <h3 className="font-medium">Internal data</h3>
        <p className="text-sm text-muted-foreground">
          The internal records TWN holds for this company — read from opsfold
        </p>
      </header>

      {state ? (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardDescription>Current equity valuation</CardDescription>
              <CardTitle>{AUD(state.currentEquityValuationAud)}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {state.valuationBasis || "no valuation basis recorded"}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>Value per issued share</CardDescription>
              <CardTitle>
                {`A$${new Intl.NumberFormat("en-AU", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 4,
                }).format(state.valuePerIssuedShareAud)}`}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {state.issuedShares.toLocaleString("en-AU")} issued shares
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardDescription>State</CardDescription>
              <CardTitle className="text-2xl">{state.stateStatus || "—"}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {state.companyName} · {state.currency}
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>No finance state</CardTitle>
            <CardDescription>
              opsfold has no finance state for this company yet.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {state && state.positions.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Positions</CardTitle>
            <CardDescription>
              Derived from the share rows opsfold owns
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Holder</TableHead>
                  <TableHead className="text-right">Shares</TableHead>
                  <TableHead className="text-right">Ownership</TableHead>
                  <TableHead className="text-right">Implied value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.positions.map((position) => (
                  <TableRow key={position.holder}>
                    <TableCell>{position.holder}</TableCell>
                    <TableCell className="text-right">
                      {position.shares.toLocaleString("en-AU")}
                    </TableCell>
                    <TableCell className="text-right">
                      {(position.ownershipPercent * 100).toFixed(2)}%
                    </TableCell>
                    <TableCell className="text-right">
                      {AUD(position.impliedValueAud)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {stakeholders.data ? (
        <Card>
          <CardHeader>
            <CardTitle>Internal stakeholders</CardTitle>
            <CardDescription>
              {stakeholders.data.length} stakeholders in opsfold
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Relationship</TableHead>
                  <TableHead>Country</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stakeholders.data.map((stakeholder) => (
                  <TableRow key={stakeholder.id}>
                    <TableCell>{stakeholder.name}</TableCell>
                    <TableCell>{stakeholder.email}</TableCell>
                    <TableCell>{stakeholder.currentRelationship}</TableCell>
                    <TableCell>{stakeholder.country}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
};

export default InternalPage;
