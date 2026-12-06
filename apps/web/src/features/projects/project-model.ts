import type { ProyectoEquipo } from "@cntxt/shared";

export const blankTeam = (number: number): ProyectoEquipo => ({
  numeroProyecto: number,
  titulo: "",
  contexto: [],
  esPia: false,
  integraciones: [],
  estudiantes: []
});
