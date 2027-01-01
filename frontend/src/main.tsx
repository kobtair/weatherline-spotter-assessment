import { createRoot } from "react-dom/client";
import { MantineProvider, createTheme, Input } from "@mantine/core";
import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-500.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./style.css";
import { App } from "./App";

const theme = createTheme({
  fontFamily: '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif',
  headings: {
    fontFamily: '"IBM Plex Sans", "Segoe UI", system-ui, sans-serif',
  },
  defaultRadius: "md",
  primaryColor: "dispatch",
  primaryShade: 7,
  colors: {
    dispatch: [
      "#eef8ff",
      "#dcefff",
      "#bce2fd",
      "#95d0f7",
      "#6ab9ec",
      "#419adb",
      "#237cbf",
      "#1261a6",
      "#104b88",
      "#103654",
    ],
  },
  components: {
    Input: Input.extend({ defaultProps: { size: "sm", radius: "md" } }),
  },
});
createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="light">
    <App />
  </MantineProvider>,
);
