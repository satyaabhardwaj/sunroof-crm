import "./setup";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { loadData } from "./setup";
import { PERSONA } from "./persona";
import { setHome } from "./shims/router";

setHome(PERSONA.kind === "head" ? "/sales-head" : "/my-sheet");
const root = document.getElementById("root")!;
const status = document.getElementById("boot");
loadData((t) => status && (status.textContent = t))
  .then((snap) => {
    status?.remove();
    createRoot(root).render(<App built={snap.built} />);
  })
  .catch((e) => {
    if (status) status.textContent = String(e.message || e);
  });
