export type FlightStatus = 'scheduled' | 'boarding' | 'delayed' | 'cancelled' | 'departed' | 'gate_changed' | 'unknown';

export interface Flight {
  flightNumber: string;
  airline: string;
  date: string;
  origin: string;
  destination: string;
  scheduledDeparture: string;
  estimatedDeparture: string | null;
  boardingTime: string | null;
  status: FlightStatus;
  terminal: string | null;
  gate: string | null;
  previousGate: string | null;
  /** Provider identifier. `simulated` data must always be labelled as such in the interface. */
  provider: string;
  live: boolean;
  updatedAt: string;
}

export interface FlightProvider {
  readonly id: string;
  readonly live: boolean;
  /** Returns null when the flight is unknown. Never invents data for real airports. */
  find(flightNumber: string, date: string, iata: string): Promise<Flight | null>;
}
