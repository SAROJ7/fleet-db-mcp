import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpError } from "@modelcontextprotocol/sdk/types.js";
import { getVehicleSheet, listVehicles, platesStartingWith, type Db } from "../lib/db.js";

// The spec's suggested code for "resource not found" (the SDK has no named constant for it).
const RESOURCE_NOT_FOUND = -32002;
const LIST_LIMIT = 100;

/** The sheet as text, or undefined if the plate doesn't exist. Shared with subscriptions. */
export function vehicleSheetText(db: Db, plate: string): string | undefined {
  const sheet = getVehicleSheet(db, plate);
  return sheet ? JSON.stringify(sheet, null, 2) : undefined;
}

/** Extracts the plate from a vehicle:// URI, or undefined for other URIs. */
export function plateFromUri(uri: string): string | undefined {
  const m = /^vehicle:\/\/([^/?#]+)$/i.exec(uri);
  return m ? decodeURIComponent(m[1]) : undefined;
}

// A resource TEMPLATE: one pattern, vehicle://{plate}, stands in for every vehicle.
export function registerVehicleResource(server: McpServer, db: Db) {
  server.registerResource(
    "vehicle",
    new ResourceTemplate("vehicle://{plate}", {
      // Listing is optional for templates. A small fleet is listed so clients can
      // show vehicles in a picker; a large one would rely on completion instead.
      list: async () => ({
        resources: listVehicles(db, LIST_LIMIT).map((v) => ({
          uri: `vehicle://${v.plate}`,
          name: `${v.make} ${v.model} (${v.plate})`,
          description: `Status: ${v.status}`,
          mimeType: "application/json",
        })),
      }),
      // Autocomplete for {plate}, served through completion/complete.
      complete: { plate: (value) => platesStartingWith(db, value, 20) },
    }),
    {
      title: "Vehicle sheet",
      description: "One vehicle's details, assigned driver and its 3 most recent services. Supports subscriptions.",
      mimeType: "application/json",
    },
    async (uri, { plate }) => {
      const p = decodeURIComponent(Array.isArray(plate) ? plate[0] : plate);
      const text = vehicleSheetText(db, p);
      if (!text) {
        throw new McpError(RESOURCE_NOT_FOUND, `Vehicle ${p} not found. Use resources/list or completion to find plates.`);
      }
      return { contents: [{ uri: uri.href, mimeType: "application/json", text }] };
    }
  );
}
