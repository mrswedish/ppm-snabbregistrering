export type ModuleId = string;
export type PvkNo = 1 | 2 | 3;
export type MainQuestionId = string;
export type PvkQuestionId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7';
export type StepKey = string;

export type Answer =
  | { kind: 'choice'; value: string }
  | { kind: 'multi'; values: string[]; other?: string } // values: [] = "Inga"
  | { kind: 'text'; text: string }
  | { kind: 'skipped' };
export type Answers = Partial<Record<StepKey, Answer>>;

export interface Settings {
  sjukhus: string;
  enhet: string;
  datum: string;
  moduler: ModuleId[];
}

export interface Patient extends Settings {
  id: string;
  nummer: number;
  status: 'utkast' | 'sparad';
  svar: Answers;
  skapad: string;
  andrad: string;
}

export interface AppData {
  schema: 'ppm-snabb/1';
  settings: Settings | null;
  patienter: Patient[];
  nastaNummer: number;
  andringarSedanExport: number;
  senasteExport: string | null;
}
