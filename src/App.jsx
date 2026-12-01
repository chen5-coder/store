import { useEffect, useRef, useState } from "react";
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  setDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  increment,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "./firebase";
import "./App.css";

const CATEGORIES = ["零食", "饮料", "日用品", "其他"];

const CATEGORY_META = {
  全部: { emoji: "✨", label: "全部" },
  零食: { emoji: "🍪", label: "零食" },
  饮料: { emoji: "🧋", label: "饮料" },
  日用品: { emoji: "🧴", label: "日用品" },
  其他: { emoji: "🎀", label: "其他" },
};

const QUICK_QTY_CHIPS = [1, 5, 10, 24];

const QUICK_NOTES = {
  in: ["进货补库", "批发拿货", "供应商配送"],
  out: ["门市售出", "熟客自取", "打包出货"],
};

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMoney(value) {
  return Number(value || 0).toFixed(2);
}

function getCategoryEmoji(cat) {
  return (CATEGORY_META[cat] || CATEGORY_META["其他"]).emoji;
}

export default function App() {
  const [products, setProducts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [bills, setBills] = useState([]);

  const [tab, setTab] = useState("stock"); // "stock" | "add" | "bills" | "logs"
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("全部");
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [logTypeFilter, setLogTypeFilter] = useState("all"); // "all" | "in" | "out"
  const [expandedBillId, setExpandedBillId] = useState(null);

  // 新增货品表单状态（进货价与出货价分开建档）
  const [name, setName] = useState("");
  const [category, setCategory] = useState("饮料");
  const [stock, setStock] = useState("");
  const [minStock, setMinStock] = useState("5");
  const [costPrice, setCostPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");

  // 进货 / 出货分开计价弹窗状态
  const [activeAction, setActiveAction] = useState(null); // { product, type: "in" | "out" }
  const [qtyInput, setQtyInput] = useState("1");
  const [unitPriceInput, setUnitPriceInput] = useState("");
  const [totalAmountInput, setTotalAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  // 编辑 / 删除货品弹窗状态
  const [editingProduct, setEditingProduct] = useState(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState("其他");
  const [editMinStock, setEditMinStock] = useState("5");
  const [editCostPrice, setEditCostPrice] = useState("");
  const [editSellPrice, setEditSellPrice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const tipTimerRef = useRef(null);

  const showTip = (text) => {
    setMessage(text);
    if (tipTimerRef.current) {
      clearTimeout(tipTimerRef.current);
    }
    tipTimerRef.current = setTimeout(() => {
      setMessage("");
      tipTimerRef.current = null;
    }, 2800);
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
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    };
  }, []);

  const populateActionPricing = (product, type, qtyValue = 1) => {
    const rawDefault = type === "in" ? product.costPrice : product.sellPrice;
    const defaultPrice = rawDefault != null ? Number(rawDefault) : null;
    const hasValidPrice =
      defaultPrice !== null && !Number.isNaN(defaultPrice) && defaultPrice >= 0;

    setUnitPriceInput(hasValidPrice ? String(defaultPrice) : "");
    setTotalAmountInput(hasValidPrice ? (qtyValue * defaultPrice).toFixed(2) : "");
  };

  // 打开进出货分开计价面板：进货带进货价，出货带出货价
  const openStockModal = (product, type) => {
    const initialQty = 1;
    setActiveAction({ product, type });
    setQtyInput(String(initialQty));
    populateActionPricing(product, type, initialQty);
    setNoteInput("");
  };

  const switchActionMode = (nextType) => {
    if (!activeAction || activeAction.type === nextType) return;
    if (nextType === "out" && Number(activeAction.product.stock) <= 0) {
      showTip("当前库存为 0，暂时无法切换为出货");
      return;
    }
    const parsedQty = Number(qtyInput);
    const safeQty = Number.isInteger(parsedQty) && parsedQty > 0 ? parsedQty : 1;
    setActiveAction({ ...activeAction, type: nextType });
    populateActionPricing(activeAction.product, nextType, safeQty);
  };

  const updateQuantity = (nextQtyStr) => {
    setQtyInput(nextQtyStr);
    const qty = Number(nextQtyStr);
    const priceNum = Number(unitPriceInput);
    if (
      Number.isInteger(qty) &&
      qty > 0 &&
      unitPriceInput.trim() !== "" &&
      !Number.isNaN(priceNum) &&
      priceNum >= 0
    ) {
      setTotalAmountInput((qty * priceNum).toFixed(2));
    }
  };

  const stepQuantity = (delta) => {
    const current = Number(qtyInput);
    const base = Number.isInteger(current) && current > 0 ? current : 0;
    const next = Math.max(1, base + delta);
    updateQuantity(String(next));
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

  // 打开编辑货品面板
  const openEditModal = (product) => {
    setEditingProduct(product);
    setEditName(product.name || "");
    setEditCategory(CATEGORIES.includes(product.category) ? product.category : "其他");
    setEditMinStock(String(product.minStock ?? 5));
    setEditCostPrice(product.costPrice != null ? String(product.costPrice) : "");
    setEditSellPrice(product.sellPrice != null ? String(product.sellPrice) : "");
    setConfirmDelete(false);
  };

  const handleSaveEditProduct = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;

    const cleanName = editName.trim();
    const threshold = Number(editMinStock);
    const parsedCost = editCostPrice.trim() === "" ? null : Number(editCostPrice);
    const parsedSell = editSellPrice.trim() === "" ? null : Number(editSellPrice);

    if (!cleanName) {
      showTip("货品名称不能为空");
      return;
    }
    if (Number.isNaN(threshold) || threshold < 0) {
      showTip("提醒线必须是大于等于 0 的数字");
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
      await updateDoc(doc(db, "products", editingProduct.id), {
        name: cleanName,
        category: editCategory,
        minStock: threshold,
        costPrice: parsedCost,
        sellPrice: parsedSell,
        updatedAt: serverTimestamp(),
      });
      setEditingProduct(null);
      showTip(`已更新货品：${cleanName}`);
    } catch (err) {
      console.error(err);
      showTip("更新失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!editingProduct) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    setSubmitting(true);
    try {
      const targetName = editingProduct.name;
      await deleteDoc(doc(db, "products", editingProduct.id));
      setEditingProduct(null);
      setConfirmDelete(false);
      showTip(`已删除货品：${targetName}（历史流水已保留）`);
    } catch (err) {
      console.error(err);
      showTip("删除失败，请稍后重试");
    } finally {
      setSubmitting(false);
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

    if (!cleanName || stock.trim() === "" || Number.isNaN(initStock) || initStock < 0) {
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
    if (type === "out" && Number(product.stock) < qty) {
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

  // 一键生成低库存补货清单（复制到剪贴板）
  const handleCopyRestockList = async () => {
    const lowItems = products.filter((p) => Number(p.stock) <= (p.minStock ?? 5));
    if (lowItems.length === 0) {
      showTip("目前全部货品库存充足，无需补货");
      return;
    }

    const lines = lowItems.map((p, idx) => {
      const curr = Math.max(0, Number(p.stock) || 0);
      const min = Number(p.minStock ?? 5);
      const suggested = Math.max(1, min * 2 - curr);
      const status = curr === 0 ? "已售罄" : `剩${curr}`;
      return `${idx + 1}. ${p.name} [${p.category || "其他"}]（${status}）→ 建议补货 ${suggested} 件`;
    });

    const text = `🧁 仓库补货清单 (${getLocalDateKey()})\n${lines.join("\n")}`;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showTip(`已复制 ${lowItems.length} 项补货清单，可直接粘贴到微信/WhatsApp`);
      } else {
        showTip("当前浏览器不支持自动复制");
      }
    } catch {
      showTip("复制失败，请检查浏览器剪贴板权限");
    }
  };

  // 统计指标（卖完归零 stock === 0 不计入在库货品）
  const inStockProductsCount = products.filter((p) => Number(p.stock) > 0).length;
  const totalStockUnits = products.reduce(
    (sum, p) => sum + Math.max(0, Number(p.stock) || 0),
    0
  );
  const lowStockCount = products.filter((p) => Number(p.stock) <= (p.minStock ?? 5)).length;

  const categoryCounts = {
    全部: products.length,
    零食: products.filter((p) => (p.category || "其他") === "零食").length,
    饮料: products.filter((p) => (p.category || "其他") === "饮料").length,
    日用品: products.filter((p) => (p.category || "其他") === "日用品").length,
    其他: products.filter((p) => !CATEGORIES.slice(0, 3).includes(p.category)).length,
  };

  const filteredProducts = products.filter((p) => {
    const matchName = (p.name || "").toLowerCase().includes(search.trim().toLowerCase());
    const matchCategory =
      selectedCategory === "全部" ? true : (p.category || "其他") === selectedCategory;
    const matchLow = onlyLowStock ? Number(p.stock) <= (p.minStock ?? 5) : true;
    return matchName && matchCategory && matchLow;
  });

  const filteredLogs = logs.filter((log) =>
    logTypeFilter === "all" ? true : log.type === logTypeFilter
  );

  const todayKey = getLocalDateKey();
  const todayBill = bills.find((b) => b.id === todayKey || b.dateKey === todayKey);
  const todayOutAmount = Number(todayBill?.outAmount || 0);
  const todayInAmount = Number(todayBill?.inAmount || 0);

  // 进/出货弹窗实时预览计算
  const activeQtyNum = Number(qtyInput);
  const validQtyNum = Number.isInteger(activeQtyNum) && activeQtyNum > 0 ? activeQtyNum : 0;
  const afterStockPreview = activeAction
    ? activeAction.type === "in"
      ? Number(activeAction.product.stock || 0) + validQtyNum
      : Math.max(0, Number(activeAction.product.stock || 0) - validQtyNum)
    : 0;

  const estimatedProfit =
    activeAction?.type === "out" &&
    activeAction.product.costPrice != null &&
    unitPriceInput.trim() !== "" &&
    !Number.isNaN(Number(unitPriceInput)) &&
    validQtyNum > 0
      ? (Number(unitPriceInput) - Number(activeAction.product.costPrice)) * validQtyNum
      : null;

  return (
    <div className="pastel-shell">
      <div className="bg-blob bg-blob-1" aria-hidden="true" />
      <div className="bg-blob bg-blob-2" aria-hidden="true" />
      <div className="bg-blob bg-blob-3" aria-hidden="true" />

      <div className="app-container">
        {/* 顶部奶油风招牌栏 */}
        <header className="cute-header">
          <div className="brand-wrap">
            <div className="brand-mascot" aria-hidden="true">
              🧁
            </div>
            <div>
              <h1 className="brand-title">仓库进出货小本</h1>
              <p className="brand-subtitle">奶油记账 · 进价售价分算更清晰</p>
            </div>
          </div>
          <span className="today-pill">📅 {todayKey}</span>
        </header>

        {/* 轻提示 Toast */}
        {message && (
          <div className="toast-banner" role="status">
            <span>🍓</span>
            <span>{message}</span>
          </div>
        )}

        {/* 顶部马卡龙汇总三联卡 */}
        <section className="summary-grid" aria-label="库存与今日汇总">
          <div className="summary-card summary-card--lemon">
            <div className="summary-label">🧺 在库货品</div>
            <div className="summary-value">{inStockProductsCount}</div>
            <div className="summary-sub">
              余 {totalStockUnits} 件 / 共 {products.length} 种
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setTab("stock");
              setOnlyLowStock((prev) => !prev);
            }}
            className={`summary-card summary-card--peach clickable ${
              onlyLowStock ? "is-active" : ""
            }`}
          >
            <div className="summary-label">🔔 快缺货</div>
            <div className="summary-value">{lowStockCount}</div>
            <div className="summary-sub">
              {onlyLowStock ? "已开启缺货筛选" : "点击筛选缺货/售罄"}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setTab("bills")}
            className="summary-card summary-card--mint clickable"
          >
            <div className="summary-label">💰 今日出货</div>
            <div className="summary-value">{formatMoney(todayOutAmount)}</div>
            <div className="summary-sub">进货 {formatMoney(todayInAmount)}</div>
          </button>
        </section>

        {/* 标签 1：库存清单 */}
        {tab === "stock" && (
          <div>
            {lowStockCount > 0 && (
              <div className="restock-banner">
                <span className="restock-banner-text">
                  🍮 有 <strong>{lowStockCount}</strong> 种货品快缺货或已售罄
                </span>
                <button
                  type="button"
                  onClick={handleCopyRestockList}
                  className="restock-copy-btn"
                >
                  📋 一键复制补货单
                </button>
              </div>
            )}

            <div className="search-row">
              <div className="search-input-wrap">
                <span className="search-icon" aria-hidden="true">
                  🔍
                </span>
                <input
                  type="text"
                  placeholder="搜一搜货品名称..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="cute-input cute-input--search"
                />
              </div>
              {onlyLowStock && (
                <button
                  type="button"
                  onClick={() => setOnlyLowStock(false)}
                  className="filter-reset-btn"
                >
                  看全部
                </button>
              )}
            </div>

            {/* 分类胶囊标签 */}
            <div className="category-pills" role="tablist" aria-label="货架分类筛选">
              {["全部", ...CATEGORIES].map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    data-cat={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`cat-pill ${active ? "is-active" : ""}`}
                  >
                    <span>{getCategoryEmoji(cat)}</span>
                    <span>{cat}</span>
                    <span className="cat-pill-count">{categoryCounts[cat] ?? 0}</span>
                  </button>
                );
              })}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="empty-card">
                <div className="empty-emoji">🫧</div>
                <div className="empty-title">当前条件下还没有货品哦</div>
                <div className="empty-desc">
                  可以切换分类胶囊、清空搜索，或点下方「建档」新增货品。
                </div>
              </div>
            ) : (
              <div className="card-stack">
                {filteredProducts.map((item) => {
                  const currentStock = Number(item.stock) || 0;
                  const threshold = item.minStock ?? 5;
                  const isLow = currentStock <= threshold;
                  const itemCat = CATEGORIES.includes(item.category) ? item.category : "其他";

                  return (
                    <article
                      key={item.id}
                      className={`product-card ${isLow ? "product-card--low" : ""}`}
                    >
                      <div className="product-card-top">
                        <div className="product-title-area">
                          <div className="product-name-row">
                            <span className="product-name">{item.name}</span>
                            <span className={`badge-pill badge-cat--${itemCat}`}>
                              {getCategoryEmoji(itemCat)} {itemCat}
                            </span>
                            {isLow && (
                              <span
                                className={`badge-pill ${
                                  currentStock === 0 ? "badge-status--out" : "badge-status--low"
                                }`}
                              >
                                {currentStock === 0 ? "已售罄" : "快缺货"}
                              </span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="icon-edit-btn"
                          title="编辑或删除货品"
                          aria-label={`编辑 ${item.name}`}
                        >
                          ✎
                        </button>
                      </div>

                      <div className="product-meta-row">
                        <div
                          className={`stock-chip ${
                            currentStock === 0 ? "stock-chip--empty" : ""
                          }`}
                        >
                          <span>库存</span>
                          <strong>{currentStock}</strong>
                          <span>（提醒线 {threshold}）</span>
                        </div>

                        <div className="price-tags-row">
                          <span className="price-tag price-tag--in">
                            进价 {item.costPrice != null ? formatMoney(item.costPrice) : "-"}
                          </span>
                          <span className="price-tag price-tag--out">
                            售价 {item.sellPrice != null ? formatMoney(item.sellPrice) : "-"}
                          </span>
                        </div>
                      </div>

                      <div className="product-actions-row">
                        <button
                          type="button"
                          onClick={() => openStockModal(item, "in")}
                          className="action-pill-btn action-pill-btn--in"
                        >
                          <span>📥</span>
                          <span>+ 进货</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openStockModal(item, "out")}
                          disabled={currentStock <= 0}
                          className="action-pill-btn action-pill-btn--out"
                        >
                          <span>📤</span>
                          <span>- 出货</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 标签 2：新增货品建档 */}
        {tab === "add" && (
          <form onSubmit={handleAddProduct} className="form-card">
            <h2 className="section-heading">✨ 新增货品建档</h2>

            <div className="field-group">
              <label className="field-label" htmlFor="add-name">
                货品名称 *
              </label>
              <input
                id="add-name"
                type="text"
                placeholder="例如：美禄 1kg / 草莓牛奶"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="field-group">
              <span className="field-label">分类货架（点选胶囊）</span>
              <div className="category-pills" style={{ marginBottom: 0 }}>
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    data-cat={cat}
                    onClick={() => setCategory(cat)}
                    className={`cat-pill ${category === cat ? "is-active" : ""}`}
                  >
                    <span>{getCategoryEmoji(cat)}</span>
                    <span>{cat}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label className="field-label" htmlFor="add-stock">
                  初始库存 *
                </label>
                <input
                  id="add-stock"
                  type="number"
                  min="0"
                  placeholder="数量"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="add-min">
                  低库存提醒线
                </label>
                <input
                  id="add-min"
                  type="number"
                  min="0"
                  placeholder="默认 5"
                  value={minStock}
                  onChange={(e) => setMinStock(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>
            </div>

            <div className="dual-price-box">
              <div className="dual-price-title">🏷️ 进货 / 出货分开预设单价（选填）</div>
              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="add-cost">
                    进货单价（成本）
                  </label>
                  <input
                    id="add-cost"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="如 10.50"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    className="cute-input cute-input--box"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="add-sell">
                    出货单价（售价）
                  </label>
                  <input
                    id="add-sell"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="如 15.00"
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    className="cute-input cute-input--box"
                  />
                </div>
              </div>
            </div>

            <button type="submit" disabled={submitting} className="primary-cute-btn">
              {submitting ? "保存中..." : "🍓 保存货品到仓库"}
            </button>
          </form>
        )}

        {/* 标签 3：日期账单（每天固定 1 条，进出金额分开统计 + 净收支） */}
        {tab === "bills" && (
          <div className="card-stack">
            {bills.length === 0 ? (
              <div className="empty-card">
                <div className="empty-emoji">🧾</div>
                <div className="empty-title">暂无日期账单</div>
                <div className="empty-desc">发生进货或出货后会自动汇总到当天唯一账单。</div>
              </div>
            ) : (
              bills.map((bill) => {
                const dateLabel = bill.dateKey || bill.id;
                const inAmt = Number(bill.inAmount || 0);
                const outAmt = Number(bill.outAmount || 0);
                const inQty = Number(bill.inCount || 0);
                const outQty = Number(bill.outCount || 0);
                const moves = Number(bill.moveCount || 0);
                const netCashflow = outAmt - inAmt;
                const isToday = dateLabel === todayKey;
                const isExpanded = expandedBillId === bill.id;
                const dayLogs = isExpanded
                  ? logs.filter((l) => l.dateKey === dateLabel)
                  : [];

                return (
                  <article
                    key={bill.id}
                    className={`bill-card ${isToday ? "bill-card--today" : ""}`}
                  >
                    <div className="bill-header">
                      <div className="bill-date">
                        <span>📅 {dateLabel}</span>
                        {isToday && <span className="today-badge">今天</span>}
                      </div>
                      <span className="bill-moves-pill">共 {moves} 笔</span>
                    </div>

                    <div className="bill-metrics">
                      <div className="bill-metric-box bill-metric-box--out">
                        <div>📤 出货 {outQty} 件</div>
                        <div className="bill-metric-amt">+{formatMoney(outAmt)}</div>
                      </div>
                      <div className="bill-metric-box bill-metric-box--in">
                        <div>📥 进货 {inQty} 件</div>
                        <div className="bill-metric-amt">-{formatMoney(inAmt)}</div>
                      </div>
                    </div>

                    <div className="bill-footer">
                      <span
                        className={`net-pill ${
                          netCashflow >= 0 ? "net-pill--pos" : "net-pill--neg"
                        }`}
                      >
                        净收支 {netCashflow >= 0 ? `+${formatMoney(netCashflow)}` : formatMoney(netCashflow)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBillId((prev) => (prev === bill.id ? null : bill.id))
                        }
                        className="bill-expand-btn"
                      >
                        {isExpanded ? "收起明细 ▲" : "查看当日明细 ▼"}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="bill-day-logs">
                        {dayLogs.length === 0 ? (
                          <div className="empty-desc">当天暂无流水记录</div>
                        ) : (
                          dayLogs.map((dl) => (
                            <div key={dl.id} className="mini-log-row">
                              <span>
                                <strong>{dl.type === "in" ? `+${dl.quantity}` : `-${dl.quantity}`}</strong>{" "}
                                {dl.productName}
                              </span>
                              <span
                                className={
                                  dl.type === "in"
                                    ? "log-amount-text--in"
                                    : "log-amount-text--out"
                                }
                                style={{ fontWeight: 700 }}
                              >
                                {dl.amount != null
                                  ? `${dl.type === "in" ? "进" : "出"} ${formatMoney(dl.amount)}`
                                  : dl.note || "-"}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}

        {/* 标签 4：进出货流水 */}
        {tab === "logs" && (
          <div>
            <div className="log-filter-bar">
              {[
                { key: "all", label: "✨ 全部流水" },
                { key: "in", label: "📥 只看进货" },
                { key: "out", label: "📤 只看出货" },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  data-cat={opt.key === "in" ? "日用品" : opt.key === "out" ? "零食" : "全部"}
                  onClick={() => setLogTypeFilter(opt.key)}
                  className={`cat-pill ${logTypeFilter === opt.key ? "is-active" : ""}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filteredLogs.length === 0 ? (
              <div className="empty-card">
                <div className="empty-emoji">📝</div>
                <div className="empty-title">暂无进出货流水</div>
                <div className="empty-desc">去库存页点「+ 进货」或「- 出货」即可生成记录。</div>
              </div>
            ) : (
              <div className="card-stack">
                {filteredLogs.map((log) => {
                  const isIn = log.type === "in";
                  return (
                    <article
                      key={log.id}
                      className={`log-card ${isIn ? "log-card--in" : "log-card--out"}`}
                    >
                      <div className="log-top">
                        <div className="log-title-wrap">
                          <span
                            className={`log-type-badge ${
                              isIn ? "log-type-badge--in" : "log-type-badge--out"
                            }`}
                          >
                            {isIn ? `进货 +${log.quantity}` : `出货 -${log.quantity}`}
                          </span>
                          <strong>{log.productName}</strong>
                          {log.category && (
                            <span className="badge-pill badge-cat--其他">
                              {getCategoryEmoji(log.category)} {log.category}
                            </span>
                          )}
                        </div>

                        {log.amount != null && Number(log.amount) > 0 && (
                          <span
                            className={`log-amount-text ${
                              isIn ? "log-amount-text--in" : "log-amount-text--out"
                            }`}
                          >
                            {isIn ? `-${formatMoney(log.amount)}` : `+${formatMoney(log.amount)}`}
                          </span>
                        )}
                      </div>

                      <div className="log-sub">
                        <span>📅 {log.dateKey || "-"}</span>
                        {log.unitPrice != null && Number(log.unitPrice) >= 0 && (
                          <span>
                            {isIn ? "进货单价" : "出货单价"} {formatMoney(log.unitPrice)}
                          </span>
                        )}
                        <span>备注：{log.note || "-"}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 底部悬浮胶囊导航栏 */}
      <nav className="bottom-nav-wrap" aria-label="主导航">
        <div className="bottom-nav">
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`nav-item ${tab === "stock" ? "is-active" : ""}`}
          >
            <span className="nav-item-icon">🧺</span>
            <span>库存</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("add")}
            className={`nav-item ${tab === "add" ? "is-active" : ""}`}
          >
            <span className="nav-item-icon">✨</span>
            <span>建档</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("bills")}
            className={`nav-item ${tab === "bills" ? "is-active" : ""}`}
          >
            <span className="nav-item-icon">🧾</span>
            <span>账单</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("logs")}
            className={`nav-item ${tab === "logs" ? "is-active" : ""}`}
          >
            <span className="nav-item-icon">📝</span>
            <span>流水</span>
          </button>
        </div>
      </nav>

      {/* 进货 / 出货分开计价面板 */}
      {activeAction && (
        <div
          className="modal-overlay"
          onClick={() => setActiveAction(null)}
          role="dialog"
          aria-modal="true"
          aria-label="进出货计价面板"
        >
          <form
            onSubmit={handleConfirmStockMove}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />

            {/* 进货 / 出货双模式切换 */}
            <div className="mode-switch">
              <button
                type="button"
                onClick={() => switchActionMode("in")}
                className={`mode-switch-btn ${activeAction.type === "in" ? "is-in" : ""}`}
              >
                📥 进货入库 · 记进货价
              </button>
              <button
                type="button"
                onClick={() => switchActionMode("out")}
                className={`mode-switch-btn ${activeAction.type === "out" ? "is-out" : ""}`}
              >
                📤 出货售出 · 记出货价
              </button>
            </div>

            {/* 货品信息与参考双价 */}
            <div className="sheet-product-banner">
              <div className="sheet-product-title">
                <span>
                  {getCategoryEmoji(activeAction.product.category)} {activeAction.product.name}
                </span>
                <span className="stock-chip" style={{ padding: "3px 9px", fontSize: 12 }}>
                  现有 <strong>{activeAction.product.stock}</strong> → 预计{" "}
                  <strong>{afterStockPreview}</strong>
                </span>
              </div>
              <div className="sheet-ref-prices">
                <span className="price-tag price-tag--in">
                  参考进价{" "}
                  {activeAction.product.costPrice != null
                    ? formatMoney(activeAction.product.costPrice)
                    : "-"}
                </span>
                <span className="price-tag price-tag--out">
                  参考售价{" "}
                  {activeAction.product.sellPrice != null
                    ? formatMoney(activeAction.product.sellPrice)
                    : "-"}
                </span>
              </div>
            </div>

            {/* 数量步进与快捷胶囊 */}
            <div className="field-group">
              <label className="field-label" htmlFor="move-qty">
                变动数量
              </label>
              <div className="qty-stepper-row">
                <button
                  type="button"
                  onClick={() => stepQuantity(-1)}
                  className="stepper-btn"
                  aria-label="减少数量"
                >
                  −
                </button>
                <input
                  id="move-qty"
                  type="number"
                  min="1"
                  value={qtyInput}
                  onChange={(e) => updateQuantity(e.target.value)}
                  className="cute-input cute-input--box"
                  style={{ textAlign: "center", fontWeight: 800, fontSize: 16 }}
                />
                <button
                  type="button"
                  onClick={() => stepQuantity(1)}
                  className="stepper-btn"
                  aria-label="增加数量"
                >
                  +
                </button>
              </div>
              <div className="quick-chips">
                {QUICK_QTY_CHIPS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => updateQuantity(String(n))}
                    className="quick-chip"
                  >
                    {n} 件
                  </button>
                ))}
              </div>
            </div>

            {/* 分开计价面板（进货绿成本 / 出货粉营收） */}
            <div
              className={`pricing-panel ${
                activeAction.type === "in" ? "pricing-panel--in" : "pricing-panel--out"
              }`}
            >
              <div className="pricing-panel-head">
                <span>
                  {activeAction.type === "in"
                    ? "💚 进货成本计价面板"
                    : "🩷 出货营收计价面板"}
                </span>
                <span>{activeAction.type === "in" ? "同步更新进货价" : "同步更新出货价"}</span>
              </div>

              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="move-unit-price">
                    {activeAction.type === "in" ? "进货单价" : "出货单价"}
                  </label>
                  <input
                    id="move-unit-price"
                    type="number"
                    step="0.01"
                    min="0"
                    value={unitPriceInput}
                    onChange={(e) => handleUnitPriceChange(e.target.value)}
                    placeholder="选填"
                    className="cute-input cute-input--box"
                  />
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="move-total-amount">
                    {activeAction.type === "in" ? "进货总金额" : "出货总金额"}
                  </label>
                  <input
                    id="move-total-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={totalAmountInput}
                    onChange={(e) => setTotalAmountInput(e.target.value)}
                    placeholder="自动或手填"
                    className="cute-input cute-input--box"
                  />
                </div>
              </div>

              <div className="pricing-hint">
                <span>填写单价后自动按数量计算总额</span>
                {estimatedProfit !== null && (
                  <strong>
                    预估毛利：{estimatedProfit >= 0 ? "+" : ""}
                    {formatMoney(estimatedProfit)}
                  </strong>
                )}
              </div>
            </div>

            {/* 备注 */}
            <div className="field-group">
              <label className="field-label" htmlFor="move-note">
                备注（选填）
              </label>
              <input
                id="move-note"
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="例如：卖给阿明 / 补货"
                className="cute-input cute-input--box"
              />
              <div className="quick-chips">
                {QUICK_NOTES[activeAction.type].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNoteInput(preset)}
                    className="quick-chip"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setActiveAction(null)}
                className="btn-soft-cancel"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={
                  activeAction.type === "in" ? "btn-confirm-in" : "btn-confirm-out"
                }
              >
                {submitting
                  ? "提交中..."
                  : activeAction.type === "in"
                  ? "确认进货入库"
                  : "确认出货售出"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 编辑 / 删除货品面板 */}
      {editingProduct && (
        <div
          className="modal-overlay"
          onClick={() => setEditingProduct(null)}
          role="dialog"
          aria-modal="true"
          aria-label="编辑货品"
        >
          <form
            onSubmit={handleSaveEditProduct}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />
            <h3 className="section-heading">✎ 编辑货品信息</h3>

            <div className="field-group">
              <label className="field-label" htmlFor="edit-name">
                货品名称 *
              </label>
              <input
                id="edit-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="field-group">
              <span className="field-label">分类货架</span>
              <div className="category-pills" style={{ marginBottom: 0 }}>
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    data-cat={cat}
                    onClick={() => setEditCategory(cat)}
                    className={`cat-pill ${editCategory === cat ? "is-active" : ""}`}
                  >
                    <span>{getCategoryEmoji(cat)}</span>
                    <span>{cat}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="edit-min-stock">
                低库存提醒线
              </label>
              <input
                id="edit-min-stock"
                type="number"
                min="0"
                value={editMinStock}
                onChange={(e) => setEditMinStock(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="dual-price-box">
              <div className="dual-price-title">🏷️ 参考进货价 / 出货价</div>
              <div className="field-row-2">
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-cost">
                    进货单价
                  </label>
                  <input
                    id="edit-cost"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editCostPrice}
                    onChange={(e) => setEditCostPrice(e.target.value)}
                    placeholder="选填"
                    className="cute-input cute-input--box"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="edit-sell">
                    出货单价
                  </label>
                  <input
                    id="edit-sell"
                    type="number"
                    step="0.01"
                    min="0"
                    value={editSellPrice}
                    onChange={(e) => setEditSellPrice(e.target.value)}
                    placeholder="选填"
                    className="cute-input cute-input--box"
                  />
                </div>
              </div>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="btn-soft-cancel"
              >
                取消
              </button>
              <button type="submit" disabled={submitting} className="primary-cute-btn" style={{ flex: 1.5 }}>
                {submitting ? "保存中..." : "保存修改"}
              </button>
            </div>

            <div className="danger-zone">
              <span className="empty-desc">删除后历史流水与每日账单仍会保留</span>
              <button
                type="button"
                disabled={submitting}
                onClick={handleDeleteProduct}
                className="btn-soft-danger"
              >
                {confirmDelete ? "再次点击确认删除" : "🗑 删除货品"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
