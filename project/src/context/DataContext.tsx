import React, {
  createContext,
  useContext,
  useState,
  ReactNode,
  useEffect,
} from "react";
import { useAuth } from "./AuthContext";
import {
  getDefaultFluidDatabase,
  FluidDatabase,
  FluidRange,
} from "../constants/fluidConstants";
import { db } from "../lib/firebase";
import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  collection,
  addDoc,
  query,
  orderBy,
} from "firebase/firestore";

export interface TankSettings {
  vesselName: string;
  tankName: string;
  shape: "Cylindrical" | "Rectangular" | "Spherical";
  maxLevel: number;
  area: number;
  height: number;
  radius?: number;
  length?: number;
  breadth?: number;
  lowFillThreshold: { min: number; max: number };
  halfFillThreshold: { min: number; max: number };
  highFillThreshold: { min: number; max: number };
  overflowThreshold: { min: number; max: number };
}

// Re-export these for backward compatibility
export type { FluidRange, FluidDatabase };

export interface TankData {
  id: string;
  vessel: string;
  tank: string;
  date: string;
  volume: number;
  density: number;
  fluid: string;
  temperature: number;
  pressure: number;
  fuelLevel: number;
  operatorName?: string;
  vesselName: string;
  tankName: string;
  area: number;
  fillPercentage: number;
  fillStatus: string;
  detectedFluid: string;
}

interface DataContextType {
  tankSettings: Record<string, TankSettings[]>;
  fluidDatabase: FluidDatabase;
  tankData: TankData[];
  saveTankSettings: (email: string, settings: TankSettings[]) => void;
  updateFluidDatabase: (fluids: FluidDatabase) => void;
  addTankData: (data: Omit<TankData, "id">) => void;
  syncToCloud: () => Promise<void>;
  getTankSettingsForUser: (email: string) => TankSettings[];
  detectFluid: (density: number) => string;
  calculateFillStatus: (
    percentage: number,
    thresholds: Pick<
      TankSettings,
      | "lowFillThreshold"
      | "halfFillThreshold"
      | "highFillThreshold"
      | "overflowThreshold"
    >
  ) => { status: string; color: string };
}

const DataContext = createContext<DataContextType | undefined>(undefined);

export function DataProvider({ children }: { children: ReactNode }) {
  const [tankSettings, setTankSettings] = useState<
    Record<string, TankSettings[]>
  >({});
  const [fluidDatabase, setFluidDatabase] = useState<FluidDatabase>(
    getDefaultFluidDatabase()
  );
  const [tankData, setTankData] = useState<TankData[]>([]);
  const { currentUser } = useAuth();

  useEffect(() => {
    let unsubscribeUserDoc: (() => void) | undefined;
    let unsubscribeTankData: (() => void) | undefined;

    const initialize = async () => {
      const email = currentUser?.email;
      if (!email) {
        setTankSettings({});
        setFluidDatabase(getDefaultFluidDatabase());
        setTankData([]);
        return;
      }

      const userDocRef = doc(db, "users", email);

      const snapshot = await getDoc(userDocRef);
      if (!snapshot.exists()) {
        await setDoc(userDocRef, {
          tankSettings: [],
          fluidDatabase: getDefaultFluidDatabase(),
        });
      } else {
        const data = snapshot.data();
        setTankSettings({
          [email]: (data?.tankSettings as TankSettings[]) || [],
        });
        setFluidDatabase(
          (data?.fluidDatabase as FluidDatabase) || getDefaultFluidDatabase()
        );
      }

      // Live updates for user doc (tank settings + fluid database)
      unsubscribeUserDoc = onSnapshot(userDocRef, (docSnap) => {
        const data = docSnap.data();
        if (!data) return;
        setTankSettings({
          [email]: (data.tankSettings as TankSettings[]) || [],
        });
        setFluidDatabase(
          (data.fluidDatabase as FluidDatabase) || getDefaultFluidDatabase()
        );
      });

      // Live updates for user's tank data
      const tankDataCol = collection(userDocRef, "tank_data");
      const q = query(tankDataCol, orderBy("date", "asc"));
      unsubscribeTankData = onSnapshot(q, (qs) => {
        const list: TankData[] = [];
        qs.forEach((d) => {
          const v = d.data() as Omit<TankData, "id"> & Partial<TankData>;
          list.push({
            id: d.id,
            vessel: (v as any).vessel ?? v.vesselName ?? "",
            tank: (v as any).tank ?? v.tankName ?? "",
            date: v.date,
            volume: v.volume,
            density: v.density,
            fluid: v.fluid,
            temperature: v.temperature,
            pressure: v.pressure,
            fuelLevel: v.fuelLevel,
            operatorName: v.operatorName,
            vesselName: v.vesselName ?? ((v as any).vessel as string) ?? "",
            tankName: v.tankName ?? ((v as any).tank as string) ?? "",
            area: v.area,
            fillPercentage: v.fillPercentage,
            fillStatus: v.fillStatus,
            detectedFluid: v.detectedFluid,
          } as TankData);
        });
        setTankData(list);
      });
    };

    initialize();

    return () => {
      if (unsubscribeUserDoc) unsubscribeUserDoc();
      if (unsubscribeTankData) unsubscribeTankData();
    };
  }, [currentUser]);

  const saveTankSettings = async (email: string, settings: TankSettings[]) => {
    const userDocRef = doc(db, "users", email);
    await setDoc(
      userDocRef,
      {
        tankSettings: settings,
      },
      { merge: true }
    );
    setTankSettings((prev) => ({ ...prev, [email]: settings }));
  };

  const updateFluidDatabase = async (fluids: FluidDatabase) => {
    const email = currentUser?.email;
    if (!email) {
      setFluidDatabase(fluids);
      return;
    }
    const userDocRef = doc(db, "users", email);
    await setDoc(
      userDocRef,
      {
        fluidDatabase: fluids,
      },
      { merge: true }
    );
    setFluidDatabase(fluids);
  };

  const addTankData = async (data: Omit<TankData, "id">) => {
    const email = currentUser?.email;
    if (!email) {
      const newData: TankData = { ...data, id: Date.now().toString() };
      setTankData((prev) => [...prev, newData]);
      return;
    }
    const userDocRef = doc(db, "users", email);
    await addDoc(collection(userDocRef, "tank_data"), data);
  };
  /*
  const syncToCloud = async () => {
    if (!supabaseClient) return;

    try {
      const { error } = await supabaseClient.from('tank_data').upsert(
        tankData.map((data) => ({
          ...data,
          user_email: currentUser,
        }))
      );

      if (error) throw error;
      console.log('Data synced to cloud successfully');
    } catch (error) {
      console.error('Failed to sync to cloud:', error);
    }
  };
*/
  const syncToCloud = async () => {
    // Not required
    return Promise.resolve();
  };

  const getTankSettingsForUser = (email: string): TankSettings[] => {
    return tankSettings[email] || [];
  };

  const detectFluid = (density: number): string => {
    for (const [fluid, range] of Object.entries(fluidDatabase)) {
      if (density >= range.min && density <= range.max) {
        return fluid;
      }
    }
    return "Unknown Fluid";
  };

  const calculateFillStatus = (
    percentage: number,
    thresholds: Pick<
      TankSettings,
      | "lowFillThreshold"
      | "halfFillThreshold"
      | "highFillThreshold"
      | "overflowThreshold"
    >
  ): { status: string; color: string } => {
    if (
      percentage >= thresholds.overflowThreshold.min &&
      percentage <= thresholds.overflowThreshold.max
    ) {
      return { status: "Overflowing", color: "#ef4444" };
    }
    if (
      percentage >= thresholds.highFillThreshold.min &&
      percentage <= thresholds.highFillThreshold.max
    ) {
      return { status: "Overfull", color: "#f97316" };
    }
    if (
      percentage >= thresholds.halfFillThreshold.min &&
      percentage <= thresholds.halfFillThreshold.max
    ) {
      return { status: "Half Filled", color: "#10b981" };
    }
    if (
      percentage >= thresholds.lowFillThreshold.min &&
      percentage <= thresholds.lowFillThreshold.max
    ) {
      return { status: "Low", color: "#f59e0b" };
    }
    return { status: "Very Low", color: "#6b7280" };
  };

  return (
    <DataContext.Provider
      value={{
        tankSettings,
        fluidDatabase,
        tankData,
        saveTankSettings,
        updateFluidDatabase,
        addTankData,
        syncToCloud,
        getTankSettingsForUser,
        detectFluid,
        calculateFillStatus,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error("useData must be used within a DataProvider");
  }
  return context;
}
