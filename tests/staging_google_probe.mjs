import { readFile } from "node:fs/promises";
import { getAccessToken } from "web-auth-library/google";

const credentialPath = process.env.GOOGLE_CREDENTIAL_FILE;
if (!credentialPath) throw new Error("GOOGLE_CREDENTIAL_FILE is required");
const credentials = await readFile(credentialPath, "utf8");
const token = await getAccessToken({
  credentials,
  scope: "https://www.googleapis.com/auth/spreadsheets",
});
const query = new URLSearchParams();
query.append("ranges", "'Leads'!A1:X1");
query.append("ranges", "'Sales Events'!A1:K1");
query.append("ranges", "'Leads'!A2:A1000");
query.append("ranges", "'Sales Events'!A2:A1000");
const response = await fetch(
  "https://sheets.googleapis.com/v4/spreadsheets/1rkprszdvfQJt433_U6fRkelnqzz9pdk0MNPp4WBReAM/values:batchGet?" +
    query,
  { headers: { Authorization: `Bearer ${token}` } },
);
const body = await response.json();
if (!response.ok) throw new Error(`Sheets read failed HTTP ${response.status}`);
const counts = (body.valueRanges || []).slice(0, 2).map((range) => range.values?.[0]?.length || 0);
if (JSON.stringify(counts) !== JSON.stringify([24, 11]))
  throw new Error(`Unexpected header widths ${JSON.stringify(counts)}`);
const leadId = process.env.PROBE_LEAD_ID;
const eventPrefix = process.env.PROBE_EVENT_PREFIX;
const leadIds = body.valueRanges?.[2]?.values || [];
const eventIds = body.valueRanges?.[3]?.values || [];
const matches = {
  leads: leadId ? leadIds.flatMap((row, index) => (row[0] === leadId ? [index + 2] : [])) : [],
  events: eventPrefix
    ? eventIds.flatMap((row, index) =>
        String(row[0] || "").startsWith(eventPrefix) ? [index + 2] : [],
      )
    : [],
};
const matchingEventIds = eventPrefix
  ? eventIds.map((row) => String(row[0] || "")).filter((id) => id.startsWith(eventPrefix))
  : [];
console.log(
  JSON.stringify({
    authentication: "passed",
    read: "passed",
    headerWidths: counts,
    scope: "spreadsheets",
    probeMatches: {
      leadCount: matches.leads.length,
      leadRows: matches.leads,
      eventCount: matches.events.length,
      uniqueEventCount: new Set(matchingEventIds).size,
      eventRows: matches.events,
    },
  }),
);
