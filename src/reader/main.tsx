import React from "react";
import ReactDOM from "react-dom/client";

import App from "./App";
import "../index.css";

const root = document.getElementById("reader-root");
if (!root) {
  throw new Error("reader root missing");
}

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
