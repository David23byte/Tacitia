import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/design-system.css";
import { App } from "./App";
import { MiniMirror } from "./components/MiniMirror";

// The bottom-right Mini-Mirror lives at /mini; everything else is the full app.
const isMini = window.location.pathname.replace(/\/+$/, "") === "/mini";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{isMini ? <MiniMirror /> : <App />}</StrictMode>
);
