/**
 * Runs before any page module: every API call of the CRM's own code goes to the built-in stand-in (mock-api.ts), once
 * the data file has loaded. The pages create their API client when their modules load, so the adapter is set here first.
 */
import axios, { type AxiosAdapter } from "axios";
import { mockAdapter } from "./mock-api";
import { PERSONA } from "./persona";

(window as unknown as { __CRM_ARTIFACT__: boolean }).__CRM_ARTIFACT__ = true; // the pages leave out what the frame refuses (download, print)
let resolve: (a: AxiosAdapter) => void = () => undefined;
const adapter = new Promise<AxiosAdapter>((r) => (resolve = r));
axios.defaults.adapter = async (config) => (await adapter)(config);

export async function loadData(onProgress: (text: string) => void) {
  const res = await fetch("data.json");
  if (!res.ok || !res.body) throw new Error("The data of this copy did not load (" + res.status + ").");
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(`Loading the leads… ${(got / 1048576).toFixed(1)} MB`);
  }
  const text = new TextDecoder().decode(await new Blob(parts as BlobPart[]).arrayBuffer());
  const snap = JSON.parse(text);
  resolve(mockAdapter(snap, PERSONA));
  return snap;
}
