import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  ReactNode,
} from "react";
import { db, auth } from "../firebase";
import {
  collection,
  addDoc,
  onSnapshot,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
  runTransaction,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";

import { Order, OrderItem, OrderStatus } from "../types";
 
type OrdersContextValue = {
  orders: Order[];
  addOrder: (order: Omit<Order, "id">) => Promise<string>;
  updateOrderStatus: (id: string, status: OrderStatus) => Promise<void>;
  updateOrderItems: (id: string, items: OrderItem[]) => Promise<void>;
  updateOrderTable: (id: string, table: string) => Promise<void>;
  deleteOrder: (id: string) => Promise<void>;
  markOrderPaid: (
    id: string,
    method: "cash" | "pin",
    tip: number,
    paidTotal: number,
    discountAmount: number
  ) => Promise<void>;
};
 
const OrdersContext = createContext<OrdersContextValue | undefined>(undefined);
 
export const OrdersProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [orders, setOrders] = useState<Order[]>([]);
 
  useEffect(() => {
    // Pas een Firestore-listener opzetten zodra Firebase Auth een geldig
    // ingelogde gebruiker heeft — anders faalt de listener stil met
    // permission-denied vóórdat iemand ooit heeft ingelogd, en hij herstelt
    // zichzelf niet automatisch daarna.
    let unsubSnapshot: (() => void) | null = null;
 
    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      // Ruim een eventuele oude listener op bij elke auth-wijziging
      if (unsubSnapshot) {
        unsubSnapshot();
        unsubSnapshot = null;
      }
 
      if (!firebaseUser) {
        setOrders([]);
        return;
      }
 
      console.log("[FIRESTORE] Listening to orders…");
 
      unsubSnapshot = onSnapshot(
        collection(db, "orders"),
        (snapshot) => {
          const formatted = snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              table: data.table ?? "",
              status: (
                data.status === "Afgehandeld" ? "Afgehandeld" :
                data.status === "Betaald" ? "Betaald" : "Open"
              ) as OrderStatus,
              createdAt: data.createdAt ?? null,
              timestamp: data.timestamp ?? null,
              orderNumber: data.orderNumber ?? undefined,
              waiter: data.waiter ?? "Onbekend",
              paymentMethod: data.paymentMethod ?? undefined,
              tip: data.tip ?? undefined,
              paidTotal: data.paidTotal ?? undefined,
              paidAt: data.paidAt ?? undefined,
              discountAmount: data.discountAmount ?? undefined,
              items: (data.items || []).map((i: any) => ({
                dishId: i.dishId ?? "",
                name: i.name ?? "Onbekend",
                price: i.price ?? 0,
                qty: i.qty ?? 0,
                vatRate: i.vatRate ?? 9,
                note: i.note ?? undefined,
                modifiers: (i.modifiers ?? []).map((m: any) => ({
                  id: m.id ?? "",
                  name: m.name ?? "",
                  price: m.price ?? 0,
                })),
              })),
            } as Order;
          });
 
          console.log("[FIRESTORE] Orders mapped:", formatted);
          setOrders(formatted);
        },
        (error) => {
          // Nu wel expliciet afgevangen in plaats van stil te crashen
          console.error("[FIRESTORE] orders listener error:", error);
        }
      );
    });
 
    return () => {
      unsubAuth();
      if (unsubSnapshot) unsubSnapshot();
    };
  }, []);
 
  const addOrder = async (order: Omit<Order, "id">) => {
    console.log("[FIRESTORE] addOrder =", order);
    const now = new Date();
    const yearMonth = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
    const counterRef = doc(db, "orderCounters", yearMonth);
 
    const orderNumber = await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      let newCount = 1;
      if (snap.exists()) {
        newCount = (snap.data().last ?? 0) + 1;
        tx.update(counterRef, { last: newCount });
      } else {
        tx.set(counterRef, { last: 1 });
      }
      return `${yearMonth}-${String(newCount).padStart(5, "0")}`;
    });
 
 const ref = await addDoc(collection(db, "orders"), {
      ...order,
      orderNumber,
      createdAt: serverTimestamp(),
      timestamp: Date.now(),
    });
    return ref.id;
  };
 
  const updateOrderStatus = async (id: string, status: OrderStatus) => {
    console.log("[FIRESTORE] updateOrderStatus", id, status);
    await updateDoc(doc(db, "orders", id), { status });
  };
 
const updateOrderItems = async (id: string, items: OrderItem[]) => {
  console.log("[FIRESTORE] updateOrderItems", id, items);
  
  // Strip undefined velden — Firestore accepteert die niet
  const cleanItems = items.map((item) => {
    const clean: any = {
      dishId: item.dishId,
      name: item.name,
      price: item.price,
      qty: item.qty,
      vatRate: item.vatRate ?? 9,
      modifiers: (item.modifiers ?? []).map((m) => ({
        id: m.id,
        name: m.name,
        price: m.price,
      })),
    };
    if (item.note !== undefined) clean.note = item.note;
    if (item.discount !== undefined) clean.discount = item.discount;
    return clean;
  });

  await updateDoc(doc(db, "orders", id), { items: cleanItems });
};
 
  const updateOrderTable = async (id: string, table: string) => {
    console.log("[FIRESTORE] updateOrderTable", id, table);
    await updateDoc(doc(db, "orders", id), { table });
  };
 
  const deleteOrder = async (id: string) => {
    console.log("[FIRESTORE] deleteOrder", id);
    await deleteDoc(doc(db, "orders", id));
  };
 
  const markOrderPaid = async (
  id: string,
  method: "cash" | "pin",
  tip: number,
  paidTotal: number,
  discountAmount: number
) => {
  console.log("[FIRESTORE] markOrderPaid", id, method, tip, paidTotal, discountAmount);
  await updateDoc(doc(db, "orders", id), {
    status: "Betaald",
    paymentMethod: method,
    tip,
    paidTotal,
    discountAmount,
    paidAt: Date.now(),
  });
};
 
 
  const value = useMemo(
    () => ({
      orders, addOrder, updateOrderStatus, updateOrderItems,
      updateOrderTable, deleteOrder, markOrderPaid,
    }),
    [orders]
  );
 
  return <OrdersContext.Provider value={value}>{children}</OrdersContext.Provider>;
};
 
export function useOrdersContext() {
  const ctx = useContext(OrdersContext);
  if (!ctx) throw new Error("useOrdersContext must be used within OrdersProvider");
  return ctx;
}