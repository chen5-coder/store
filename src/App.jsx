import { useEffect, useState } from "react";
import {
  collection,
  addDoc,
  updateDoc,
  setDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  increment,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase";

const CATEGORIES = ["零食", "饮料", "日用品", "其他"];

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function App() {
  const [products, setProducts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [bills, setBills] = useState([]);

  const [tab, setTab] = useState("stock"); // "stock" | "add" | "bills" | "logs"
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("全部");
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // 新增商品表单状态（区分进货价与出货价）
  const [name, setName] = useState("");
  const [category, setCategory] = useState("饮料");
  const [stock, setStock] = useState("");
  const [minStock, setMinStock] = useState("5");
  const [costPrice, setCostPrice] = useState(""); // 进货单价
  const [sellPrice, setSellPrice] = useState(""); // 出货单价

  // 进出货弹窗状态
  const [activeAction, setActiveAction] = useState(null); // { product, type: "in" | "out" }
  const [qtyInput, setQtyInput] = useState("1");
  const [unitPriceInput, setUnitPriceInput] = useState("");
  const [totalAmountInput, setTotalAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  const showTip = (text) => {
    setMessage(text);
    setTimeout(() => setMessage(""), 2600);
  };

  // 同一天打开多次也只保证存在 1 条当天账单（以 YYYY-MM-DD 为文档 ID）
  const ensureDailyBill = async (dateKey = getLocalDateKey()) => {
    const billRef = doc(db, "daily_bills", dateKey);
    await setDoc(
      billRef,
      {
        dateKey,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  };

  useEffect(() => {
    ensureDailyBill().catch((err) => console.error("初始化当日账单失败:", err));

    const qProducts = query(collection(db, "products"), orderBy("createdAt", "desc"));
    const unsubProducts = onSnapshot(qProducts, (snap) => {
      setProducts(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qLogs = query(collection(db, "stock_logs"), orderBy("createdAt", "desc"));
    const unsubLogs = onSnapshot(qLogs, (snap) => {
      setLogs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const qBills = query(collection(db, "daily_bills"), orderBy("dateKey", "desc"));
    const unsubBills = onSnapshot(qBills, (snap) => {
      setBills(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubProducts();
      unsubLogs();
      unsubBills();
    };
  }, []);

  // 打开进出货弹窗：进货默认带进货价，出货默认带出货价
  const openStockModal = (product, type) => {
    const initialQty = 1;
    const defaultPrice =
      type === "in"
        ? product.costPrice != null
          ? Number(product.costPrice)
          : null
        : product.sellPrice != null
        ? Number(product.sellPrice)
        : null;

    const hasValidPrice = defaultPrice !== null && !Number.isNaN(defaultPrice) && defaultPrice >= 0;

    setActiveAction({ product, type });
    setQtyInput(String(initialQty));
    setUnitPriceInput(hasValidPrice ? String(defaultPrice) : "");
    setTotalAmountInput(hasValidPrice ? (initialQty * defaultPrice).toFixed(2) : "");
    setNoteInput("");
  };

  const handleQtyChange = (val) => {
    setQtyInput(val);
    const qty = Number(val);
    const priceNum = Number(unitPriceInput);
    if (Number.isInteger(qty) && qty > 0 && unitPriceInput.trim() !== "" && !Number.isNaN(priceNum)) {
      setTotalAmountInput((qty * priceNum).toFixed(2));
    }
  };

  const handleUnitPriceChange = (val) => {
    setUnitPriceInput(val);
    const qty = Number(qtyInput);
    const priceNum = Number(val);
    if (val.trim() === "") {
      setTotalAmountInput("");
      return;
    }
    if (Number.isInteger(qty) && qty > 0 && !Number.isNaN(priceNum) && priceNum >= 0) {
      setTotalAmountInput((qty * priceNum).toFixed(2));
    }
  };

  // 新增货品
  const handleAddProduct = async (e) => {
    e.preventDefault();
    const cleanName = name.trim();
    const initStock = Number(stock);
    const threshold = Number(minStock);
    const parsedCost = costPrice.trim() === "" ? null : Number(costPrice);
    const parsedSell = sellPrice.trim() === "" ? null : Number(sellPrice);

    if (!cleanName || Number.isNaN(initStock) || initStock < 0) {
      showTip("请填写货品名称和有效的初始库存（>= 0）");
      return;
    }
    if (parsedCost !== null && (Number.isNaN(parsedCost) || parsedCost < 0)) {
      showTip("进货单价必须是大于等于 0 的数字");
      return;
    }
    if (parsedSell !== null && (Number.isNaN(parsedSell) || parsedSell < 0)) {
      showTip("出货单价必须是大于等于 0 的数字");
      return;
    }

    setSubmitting(true);
    try {
      const todayKey = getLocalDateKey();
      const docRef = await addDoc(collection(db, "products"), {
        name: cleanName,
        category,
        stock: initStock,
        minStock: Number.isNaN(threshold) || threshold < 0 ? 5 : threshold,
        costPrice: parsedCost,
        sellPrice: parsedSell,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const initInAmount =
        initStock > 0 && parsedCost !== null ? Number((initStock * parsedCost).toFixed(2)) : 0;

      if (initStock > 0) {
        await addDoc(collection(db, "stock_logs"), {
          productId: docRef.id,
          productName: cleanName,
          category,
          type: "in",
          quantity: initStock,
          unitPrice: parsedCost,
          amount: initInAmount > 0 ? initInAmount : null,
          note: "初始建档入库",
          dateKey: todayKey,
          createdAt: serverTimestamp(),
        });
      }

      await setDoc(
        doc(db, "daily_bills", todayKey),
        {
          dateKey: todayKey,
          inCount: increment(initStock > 0 ? initStock : 0),
          inAmount: increment(initInAmount),
          moveCount: increment(initStock > 0 ? 1 : 0),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setName("");
      setCategory("饮料");
      setStock("");
      setMinStock("5");
      setCostPrice("");
      setSellPrice("");
      setSelectedCategory("全部");
      setTab("stock");
      showTip(`已新增货品：${cleanName}（${category}）`);
    } catch (err) {
      console.error(err);
      showTip("新增失败，请检查网络或 Firestore 规则");
    } finally {
      setSubmitting(false);
    }
  };

  // 确认进货 / 出货（单条流水 + 各自价格 + 更新库存 + 累加当天唯一账单）
  const handleConfirmStockMove = async (e) => {
    e.preventDefault();
    if (!activeAction) return;

    const { product, type } = activeAction;
    const qty = Number(qtyInput);
    const parsedUnitPrice = unitPriceInput.trim() === "" ? null : Number(unitPriceInput);
    const parsedTotalAmount = totalAmountInput.trim() === "" ? 0 : Number(totalAmountInput);

    if (!Number.isInteger(qty) || qty <= 0) {
      showTip("变动数量必须是大于 0 的整数");
      return;
    }
    if (type === "out" && product.stock < qty) {
      showTip(`库存不足！当前仅剩 ${product.stock} 件`);
      return;
    }
    if (parsedUnitPrice !== null && (Number.isNaN(parsedUnitPrice) || parsedUnitPrice < 0)) {
      showTip("单价不能为负数");
      return;
    }
    if (Number.isNaN(parsedTotalAmount) || parsedTotalAmount < 0) {
      showTip("金额不能为负数");
      return;
    }

    setSubmitting(true);
    try {
      const todayKey = getLocalDateKey();
      const itemCategory = product.category || "其他";
      const delta = type === "in" ? qty : -qty;
      const roundedAmount = Number(parsedTotalAmount.toFixed(2));

      const productPatch = {
        stock: increment(delta),
        updatedAt: serverTimestamp(),
      };
      if (parsedUnitPrice !== null) {
        if (type === "in") productPatch.costPrice = parsedUnitPrice;
        if (type === "out") productPatch.sellPrice = parsedUnitPrice;
      }

      await updateDoc(doc(db, "products", product.id), productPatch);

      await addDoc(collection(db, "stock_logs"), {
        productId: product.id,
        productName: product.name,
        category: itemCategory,
        type, // "in" 进货流水 | "out" 出货流水
        quantity: qty,
        unitPrice: parsedUnitPrice,
        amount: totalAmountInput.trim() === "" ? null : roundedAmount,
        note: noteInput.trim() || (type === "in" ? "进货补库" : "出货/售出"),
        dateKey: todayKey,
        createdAt: serverTimestamp(),
      });

      const billUpdate =
        type === "in"
          ? {
              dateKey: todayKey,
              inCount: increment(qty),
              inAmount: increment(roundedAmount),
              moveCount: increment(1),
              updatedAt: serverTimestamp(),
            }
          : {
              dateKey: todayKey,
              outCount: increment(qty),
              outAmount: increment(roundedAmount),
              moveCount: increment(1),
              updatedAt: serverTimestamp(),
            };

      await setDoc(doc(db, "daily_bills", todayKey), billUpdate, { merge: true });

      setActiveAction(null);
      setQtyInput("1");
      setUnitPriceInput("");
      setTotalAmountInput("");
      setNoteInput("");
      showTip(
        type === "in"
          ? `已记进货 +${qty}（${product.name}）${roundedAmount > 0 ? `，进货额 ${roundedAmount.toFixed(2)}` : ""}`
          : `已记出货 -${qty}（${product.name}）${roundedAmount > 0 ? `，出货额 ${roundedAmount.toFixed(2)}` : ""}`
      );
    } catch (err) {
      console.error(err);
      showTip("操作失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  // 卖完归零（stock === 0）不再算在“在库货品”里
  const inStockProductsCount = products.filter((p) => Number(p.stock) > 0).length;
  const totalStockUnits = products.reduce((sum, p) => sum + Math.max(0, Number(p.stock) || 0), 0);
  const lowStockCount = products.filter((p) => Number(p.stock) <= (p.minStock ?? 5)).length;

  const filteredProducts = products.filter((p) => {
    const matchName = p.name.toLowerCase().includes(search.trim().toLowerCase());
    const matchCategory =
      selectedCategory === "全部" ? true : (p.category || "其他") === selectedCategory;
    const matchLow = onlyLowStock ? Number(p.stock) <= (p.minStock ?? 5) : true;
    return matchName && matchCategory && matchLow;
  });

  const todayKey = getLocalDateKey();
  const todayBill = bills.find((b) => b.id === todayKey || b.dateKey === todayKey);
  const todayOutAmount = Number(todayBill?.outAmount || 0);
  const todayInAmount = Number(todayBill?.inAmount || 0);

  return (
    <div style={{ maxWidth: 540, margin: "0 auto", padding: 16, fontFamily: "sans-serif" }}>
      <h2 style={{ margin: "0 0 12px" }}>仓库进出货小本</h2>

      {message && (
        <div
          style={{
            padding: "10px 12px",
            marginBottom: 12,
            borderRadius: 8,
            background: "#eef6ff",
            border: "1px solid #90c2ff",
            fontSize: 14,
          }}
        >
          {message}
        </div>
      )}

      {/* 顶部汇总卡片 */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 14 }}>
        <div style={{ padding: 10, borderRadius: 10, border: "1px solid #ddd" }}>
          <div style={{ fontSize: 12, color: "#666" }}>在库货品（有货种）</div>
          <div style={{ fontSize: 20, fontWeight: "bold", marginTop: 4 }}>{inStockProductsCount}</div>
          <div style={{ fontSize: 11, color: "#777", marginTop: 2 }}>
            总剩 {totalStockUnits} 件 / 共建 {products.length} 种
          </div>
        </div>
        <div
          onClick={() => {
            setTab("stock");
            setOnlyLowStock((prev) => !prev);
          }}
          style={{
            padding: 10,
            borderRadius: 10,
            border: "1px solid #f5b7b1",
            background: onlyLowStock ? "#fdecea" : "#fff9f9",
            cursor: "pointer",
          }}
        >
          <div style={{ fontSize: 12, color: "#b03a2e" }}>快缺货/售罄</div>
          <div style={{ fontSize: 20, fontWeight: "bold", color: "#c0392b", marginTop: 4 }}>
            {lowStockCount}
          </div>
          <div style={{ fontSize: 11, color: "#b03a2e", marginTop: 2 }}>点击筛选查看</div>
        </div>
        <div
          onClick={() => setTab("bills")}
          style={{
            padding: 10,
            borderRadius: 10,
            border: "1px solid #d5e8d4",
            background: "#f8fcf7",
            cursor: "pointer",
          }}
        >
          <div style={{ fontSize: 12, color: "#2e7d32" }}>今日出货额</div>
          <div style={{ fontSize: 20, fontWeight: "bold", color: "#1b5e20", marginTop: 4 }}>
            {todayOutAmount.toFixed(2)}
          </div>
          <div style={{ fontSize: 11, color: "#555", marginTop: 2 }}>
            今日进货 {todayInAmount.toFixed(2)}
          </div>
        </div>
      </div>

      {/* 顶部切换标签 */}
      <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        <button onClick={() => setTab("stock")} style={{ flex: 1, padding: "8px 4px", cursor: "pointer" }}>
          库存
        </button>
        <button onClick={() => setTab("add")} style={{ flex: 1, padding: "8px 4px", cursor: "pointer" }}>
          + 建档
        </button>
        <button onClick={() => setTab("bills")} style={{ flex: 1, padding: "8px 4px", cursor: "pointer" }}>
          日期账单
        </button>
        <button onClick={() => setTab("logs")} style={{ flex: 1, padding: "8px 4px", cursor: "pointer" }}>
          流水
        </button>
      </div>

      {/* 标签 1：库存清单 */}
      {tab === "stock" && (
        <div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
            <input
              type="text"
              placeholder="搜索货品名称..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: 1, padding: 8, borderRadius: 8, border: "1px solid #ccc" }}
            />
            {onlyLowStock && (
              <button onClick={() => setOnlyLowStock(false)} style={{ padding: "8px 10px" }}>
                全部库存
              </button>
            )}
          </div>

          {/* 分类/货架筛选条 */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
            {["全部", ...CATEGORIES].map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  style={{
                    padding: "5px 10px",
                    borderRadius: 999,
                    border: active ? "1px solid #1976d2" : "1px solid #ddd",
                    background: active ? "#e3f2fd" : "#fff",
                    color: active ? "#0d47a1" : "#444",
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {filteredProducts.length === 0 ? (
            <p style={{ color: "#777", textAlign: "center", padding: 20 }}>
              当前条件下没有货品，可切换分类或点「+ 建档」添加。
            </p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filteredProducts.map((item) => {
                const currentStock = Number(item.stock) || 0;
                const isLow = currentStock <= (item.minStock ?? 5);
                return (
                  <div
                    key={item.id}
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      border: "1px solid #e0e0e0",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: "bold", fontSize: 16 }}>
                        {item.name}{" "}
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: "normal",
                            background: "#f1f3f4",
                            color: "#444",
                            padding: "2px 6px",
                            borderRadius: 6,
                            marginLeft: 4,
                          }}
                        >
                          {item.category || "其他"}
                        </span>
                        {isLow && (
                          <span
                            style={{
                              fontSize: 12,
                              color: "#c0392b",
                              background: "#fdecea",
                              padding: "2px 6px",
                              borderRadius: 6,
                              marginLeft: 6,
                            }}
                          >
                            {currentStock === 0 ? "已售罄" : "快缺货"}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 13, color: "#666", marginTop: 4 }}>
                        当前库存：<strong>{currentStock}</strong>（提醒线：{item.minStock ?? 5}）
                      </div>
                      <div style={{ fontSize: 12, color: "#777", marginTop: 2 }}>
                        {item.costPrice != null ? `进货价 ${Number(item.costPrice).toFixed(2)}` : "进货价 -"}
                        {" · "}
                        {item.sellPrice != null ? `出货价 ${Number(item.sellPrice).toFixed(2)}` : "出货价 -"}
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button
                        onClick={() => openStockModal(item, "in")}
                        style={{ padding: "8px 10px", cursor: "pointer" }}
                      >
                        + 进货
                      </button>
                      <button
                        onClick={() => openStockModal(item, "out")}
                        disabled={currentStock <= 0}
                        style={{
                          padding: "8px 10px",
                          cursor: currentStock <= 0 ? "not-allowed" : "pointer",
                          opacity: currentStock <= 0 ? 0.5 : 1,
                        }}
                      >
                        - 出货
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 标签 2：新增货品 */}
      {tab === "add" && (
        <form onSubmit={handleAddProduct} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            type="text"
            placeholder="货品名称（如：美禄 1kg）*"
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc", background: "#fff" }}
          >
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                分类/货架：{cat}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="0"
            placeholder="初始库存数量 *"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
          />
          <input
            type="number"
            min="0"
            placeholder="低库存提醒线（默认 5）"
            value={minStock}
            onChange={(e) => setMinStock(e.target.value)}
            style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
          />
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="进货单价（选填，用于算进货额）"
            value={costPrice}
            onChange={(e) => setCostPrice(e.target.value)}
            style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
          />
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="出货单价（选填，用于算本次出货金额）"
            value={sellPrice}
            onChange={(e) => setSellPrice(e.target.value)}
            style={{ padding: 10, borderRadius: 8, border: "1px solid #ccc" }}
          />
          <button
            type="submit"
            disabled={submitting}
            style={{ padding: 10, borderRadius: 8, cursor: "pointer", fontWeight: "bold" }}
          >
            {submitting ? "保存中..." : "保存货品"}
          </button>
        </form>
      )}

      {/* 标签 3：日期账单（每天固定 1 条记录，同一天多次打开/操作只累加不重复） */}
      {tab === "bills" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {bills.length === 0 ? (
            <p style={{ color: "#777", textAlign: "center", padding: 20 }}>暂无日期账单记录。</p>
          ) : (
            bills.map((bill) => {
              const dateLabel = bill.dateKey || bill.id;
              const inAmt = Number(bill.inAmount || 0);
              const outAmt = Number(bill.outAmount || 0);
              const inQty = Number(bill.inCount || 0);
              const outQty = Number(bill.outCount || 0);
              const moves = Number(bill.moveCount || 0);

              return (
                <div
                  key={bill.id}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: "1px solid #e0e0e0",
                    background: "#fafafa",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 15 }}>
                      {dateLabel} {dateLabel === todayKey ? "(今天)" : ""}
                    </strong>
                    <span style={{ fontSize: 12, color: "#666" }}>操作 {moves} 笔</span>
                  </div>
                  <div style={{ fontSize: 13, color: "#1b5e20", marginTop: 6 }}>
                    出货：{outQty} 件 · 出货金额：<strong>{outAmt.toFixed(2)}</strong>
                  </div>
                  <div style={{ fontSize: 13, color: "#444", marginTop: 2 }}>
                    进货：{inQty} 件 · 进货金额：<strong>{inAmt.toFixed(2)}</strong>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 标签 4：进出货流水（进货流水与出货流水各自独立一条，带各自价格） */}
      {tab === "logs" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {logs.length === 0 ? (
            <p style={{ color: "#777", textAlign: "center", padding: 20 }}>暂无进出货流水记录。</p>
          ) : (
            logs.map((log) => {
              const isIn = log.type === "in";
              return (
                <div
                  key={log.id}
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    border: "1px solid #eee",
                    fontSize: 14,
                  }}
                >
                  <strong>
                    {isIn ? `[进货 +${log.quantity}]` : `[出货 -${log.quantity}]`}
                  </strong>{" "}
                  {log.productName}{" "}
                  {log.category ? (
                    <span style={{ fontSize: 12, color: "#666" }}>({log.category})</span>
                  ) : null}
                  {log.unitPrice != null && Number(log.unitPrice) >= 0 ? (
                    <span style={{ fontSize: 12, color: "#555", marginLeft: 6 }}>
                      · {isIn ? "进货单价" : "出货单价"} {Number(log.unitPrice).toFixed(2)}
                    </span>
                  ) : null}
                  {log.amount != null && Number(log.amount) > 0 ? (
                    <span
                      style={{
                        marginLeft: 6,
                        color: isIn ? "#0d47a1" : "#1b5e20",
                        fontWeight: "bold",
                      }}
                    >
                      · {isIn ? "进货额" : "出货额"} {Number(log.amount).toFixed(2)}
                    </span>
                  ) : null}
                  <div style={{ fontSize: 12, color: "#666", marginTop: 2 }}>
                    日期：{log.dateKey || "-"} · 备注：{log.note}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* 进货 / 出货登记面板 */}
      {activeAction && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <form
            onSubmit={handleConfirmStockMove}
            style={{
              width: "100%",
              maxWidth: 360,
              background: "#fff",
              padding: 16,
              borderRadius: 12,
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <h3 style={{ margin: 0 }}>
              {activeAction.type === "in" ? "进货入库（记进货价）" : "出货/售出（记出货价）"}：
              {activeAction.product.name}
            </h3>
            <div style={{ fontSize: 13, color: "#666" }}>
              分类：{activeAction.product.category || "其他"} · 当前库存：{activeAction.product.stock}
            </div>

            <label style={{ fontSize: 12, color: "#555" }}>
              数量
              <input
                type="number"
                min="1"
                value={qtyInput}
                onChange={(e) => handleQtyChange(e.target.value)}
                style={{ width: "100%", padding: 8, borderRadius: 8, border: "1px solid #ccc", marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 12, color: "#555" }}>
              {activeAction.type === "in" ? "本次进货单价（选填）" : "本次出货单价（选填）"}
              <input
                type="number"
                step="0.01"
                min="0"
                value={unitPriceInput}
                onChange={(e) => handleUnitPriceChange(e.target.value)}
                placeholder="输入单价后自动算总额"
                style={{ width: "100%", padding: 8, borderRadius: 8, border: "1px solid #ccc", marginTop: 4 }}
              />
            </label>

            <label style={{ fontSize: 12, color: "#555" }}>
              {activeAction.type === "in" ? "本次进货总金额（选填）" : "本次出货总金额（选填）"}
              <input
                type="number"
                step="0.01"
                min="0"
                value={totalAmountInput}
                onChange={(e) => setTotalAmountInput(e.target.value)}
                placeholder="可自动带出或手动输入金额"
                style={{ width: "100%", padding: 8, borderRadius: 8, border: "1px solid #ccc", marginTop: 4 }}
              />
            </label>

            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="备注（如：卖给阿明 / 补货，选填）"
              style={{ padding: 8, borderRadius: 8, border: "1px solid #ccc" }}
            />

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setActiveAction(null)} style={{ padding: "8px 12px" }}>
                取消
              </button>
              <button type="submit" disabled={submitting} style={{ padding: "8px 14px", fontWeight: "bold" }}>
                {submitting ? "提交中..." : "确认"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}