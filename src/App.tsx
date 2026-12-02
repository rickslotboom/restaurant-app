import React, { useState, useEffect } from "react";
import Header from "./components/Header";
import Menu from "./components/Menu";
import FloorPlan from "./components/FloorPlan";
import KitchenView from "./components/KitchenView";
import BarView from "./components/BarView";
import BillingView from "./components/BillingView";
import BeheerView from "./components/BeheerView";
import ReportsView from "./components/ReportsView";
import Login from "./components/Login";
import SplitPaymentModal from "./components/SplitPaymentModal";
import { useOrdersContext } from "./hooks/useOrders";
import { useMenuContext } from "./hooks/useMenu";
import styles from "./App.module.css";
import { useAuthContext } from "./hooks/useAuth";
import { OrderItem } from "./types";
import RoosterView from "./components/RoosterView";
import CoffeeHallOfFame from "./components/CoffeeHallOfFame";

console.log("Header:", Header);
console.log("Menu:", Menu);
console.log("FloorPlan:", FloorPlan);
console.log("KitchenView:", KitchenView);
console.log("BarView:", BarView);
console.log("BillingView:", BillingView);
console.log("Login:", Login);

type ViewType = "floorplan" | "menu" | "kitchen" | "billing" | "bar" | "beheer" | "reports" | "rooster" | "coffeefame";

export default function App() {
  const { user, logout } = useAuthContext();
  const { orders, updateOrderStatus, updateOrderTable, addOrder, updateOrderItems, deleteOrder } = useOrdersContext();
  const { menu, addDish, deleteDish, updateDish } = useMenuContext();

  const [view, setView] = useState<ViewType>("floorplan");
  const [selected, setSelected] = useState<Record<string, number>>({});

  const [table, setTable] = useState("1");
  const [splitTable, setSplitTable] = useState<string | null>(null);

  const clearCart = () => setSelected({});

  useEffect(() => {
    if (!user) return;
    if (user.role === "keuken") setView("kitchen");
    else setView("floorplan");
  }, [user]);

  // ❌ De automatische signInAnonymously()-aanroep die hier stond is verwijderd:
  // Anonymous sign-in staat uit in Firebase sinds de beveiligingsfix van 5 aug,
  // dus deze aanroep faalde altijd en produceerde alleen nutteloze foutmeldingen
  // (auth/admin-restricted-operation) bij elke pagina-load, voor iedereen —
  // ook los van de vraag of iemand al was ingelogd.

  const handleAdd = (id: string) =>
    setSelected((s) => ({ ...s, [id]: (s[id] || 0) + 1 }));

  const handleRemove = (id: string) =>
    setSelected((s) => {
      const val = (s[id] || 0) - 1;
      if (val <= 0) {
        const copy = { ...s };
        delete copy[id];
        return copy;
      }
      return { ...s, [id]: val };
    });

  if (!user) return <Login />;

  const handleLogout = () => {
    logout();
    setView("floorplan");
    clearCart();
  };

  const handleTableSelect = (tableNumber: string) => {
    setTable(tableNumber);
    clearCart();
    setView("menu");
  };

  const handleMoveTable = async (fromTable: string, toTable: string) => {
  const tableOrders = orders.filter(
    (o) => o.table === fromTable && o.status !== "Betaald"
  );
  if (tableOrders.length === 0) return;
  try {
    await Promise.all(tableOrders.map((o) => updateOrderTable(o.id, toTable)));
    alert(`✅ Tafel ${fromTable} verplaatst naar tafel ${toTable}`);
  } catch (err) {
    alert("Er ging iets mis bij het verplaatsen.");
  }
};

const handleMergeTable = async (fromTable: string, toTable: string) => {
  const fromOrders = orders.filter((o) => o.table === fromTable && o.status !== "Betaald");
  const toOrder = orders.find((o) => o.table === toTable && o.status !== "Betaald");
  if (!toOrder || fromOrders.length === 0) return;
  try {
    // Voeg items samen in de doeltafel-order
    const mergedItems = [...toOrder.items];
    fromOrders.flatMap((o) => o.items).forEach((newItem) => {
      const existing = mergedItems.find((i) => i.dishId === newItem.dishId);
      if (existing) existing.qty += newItem.qty;
      else mergedItems.push(newItem);
    });
    await updateOrderItems(toOrder.id, mergedItems);
    // Verwijder brontafel-orders
    await Promise.all(fromOrders.map((o) => deleteOrder(o.id)));
    alert(`✅ Tafel ${fromTable} samengevoegd met tafel ${toTable}`);
  } catch (err) {
    alert("Er ging iets mis bij het samenvoegen.");
  }
};

  const handleSplitBill = (tableId: string) => {
    setSplitTable(tableId);
  };

  const handleSplitConfirm = async (
  remainingItems: OrderItem[],
  method: "cash" | "pin",
  tip: number,
  discountAmount: number
): Promise<string> => {
  if (!splitTable) return "";
  const order = orders.find(
    (o) => o.table === splitTable && o.status !== "Betaald"
  );
  if (!order) return "";
  try { 
    if (remainingItems.length === 0) {
      await updateOrderStatus(order.id, "Betaald");
      return order.id;
    } else {
      const paidItems = order.items.flatMap((item) => {
  const remainQty = remainingItems.find(r => r.dishId === item.dishId)?.qty ?? 0;
  const paidQty = item.qty - remainQty;
  if (paidQty <= 0) return [];
  const clean: any = {
    dishId: item.dishId,
    name: item.name,
    price: item.price,
    qty: paidQty,
    vatRate: item.vatRate ?? 9,
    modifiers: (item.modifiers ?? []).map(m => ({
      id: m.id,
      name: m.name,
      price: m.price,
    })),
  };
  if (item.note !== undefined) clean.note = item.note;
  return [clean];
});

      const origSubtotal = paidItems.reduce((s, i) => s + i.price * i.qty, 0);
      const paidTotal = origSubtotal - discountAmount + tip;

      console.log("[Split] paidItems:", paidItems);
      console.log("[Split] origSubtotal:", origSubtotal);
      console.log("[Split] discountAmount:", discountAmount);
      console.log("[Split] tip:", tip);
      console.log("[Split] paidTotal:", paidTotal);

      await updateOrderItems(order.id, remainingItems);
      
      const newid = await addOrder({
        table: order.table,
        status: "Open",
        waiter: order.waiter ?? "Onbekend",
        timestamp: Date.now(),
        items: paidItems,
        paymentMethod: method,
        tip,
        paidTotal,
        paidAt: Date.now(),
        discountAmount,
        skipKitchenPrint: true,
      });
      return newid;
    }
  
  } catch (err) {
    console.error("Split error:", err);
    alert("Er ging iets mis bij het splitsen: " + (err as Error).message);
    return "";
  }
};

  const splitOrder = splitTable
    ? orders.find((o) => o.table === splitTable && o.status !== "Betaald")
    : null;

  const isManager = user.role === "manager";
  const isBediening = user.role === "bediening";
  const isKeuken = user.role === "keuken";

  return (
    <div className={styles.app}>
      <Header
        view={view}
        setView={(newView) => {
          if (isKeuken && newView !== "kitchen" && newView !== "bar") return;
          setView(newView);
        }}
        orderCount={orders.filter((o) => o.status === "Open").length}
        onLogout={handleLogout}
        user={user}
      />

      <main className={styles.main}>

        {/* Plattegrond */}
        {(isBediening || isManager) && view === "floorplan" && (
          <FloorPlan
  orders={orders}
  onTableSelect={handleTableSelect}
  onMoveTable={handleMoveTable}
  onMergeTable={handleMergeTable}
  onSplitBill={handleSplitBill}
/>
        )}

        {/* Menu / bestellen */}
        {(isBediening || isManager) && view === "menu" && (
          <Menu
            menu={menu}
            selected={selected}
            table={table}
            onAdd={handleAdd}
            onRemove={handleRemove}
            onBack={() => setView("floorplan")}
            onClearCart={clearCart}
            orders={orders}
            onUpdateStatus={updateOrderStatus}
          />
        )}

        {/* Afrekenen */}
        {(isBediening || isManager) && view === "billing" && (
          <BillingView
            orders={orders}
            onUpdateStatus={updateOrderStatus}
          />
        )}

        {/* Keuken */}
        {(isKeuken || isManager) && view === "kitchen" && (
          <KitchenView
            menu={menu}
            orders={orders}
            onUpdateStatus={updateOrderStatus}
            onLogout={handleLogout}
          />
        )}

        {/* Bar */}
        {(isKeuken || isManager) && view === "bar" && (
          <BarView
            orders={orders}
            menu={menu}
            onUpdateStatus={updateOrderStatus}
            onLogout={handleLogout}
          />
        )}

        {/* Beheer — alleen manager */}
        {isManager && view === "beheer" && (
         <BeheerView
  menu={menu}
  onAddDish={addDish}
  onUpdateDish={updateDish}
  onDeleteDish={deleteDish}
/>
        )}

          {/* Rapporten — alleen manager */}
{isManager && view === "reports" && (
  <ReportsView orders={orders} />
)}

{/* Rooster — alleen manager */}
{isManager && view === "rooster" && (
  <RoosterView />
)}

{isManager && view === "coffeefame" && (
  <CoffeeHallOfFame orders={orders} menu={menu} />
)}

      </main>

      {splitOrder && (
        <SplitPaymentModal
          order={splitOrder}
          onConfirm={handleSplitConfirm}
          onCancel={() => setSplitTable(null)}
        />
      )}
    </div>
  );

}


