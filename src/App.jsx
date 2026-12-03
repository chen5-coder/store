import { useEffect, useRef, useState } from "react";
import {
  collection,
  updateDoc,
  deleteDoc,
  setDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  increment,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import "./App.css";
import "./App.polish.css";
import {
  clearStoredSession,
  getRegisteredAccountCount,
  getStoredSession,
  loginLocalAccount,
  registerLocalAccount,
} from "./localAuth";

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

function getOffsetDateKey(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return getLocalDateKey(d);
}

function getLastNDaysKeys(days = 7) {
  const keys = [];
  const base = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    keys.push(getLocalDateKey(d));
  }
  return keys;
}

function getTimeString(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function generateReceiptNo(dateKeyStr) {
  const now = new Date();
  const cleanDate = (dateKeyStr || getLocalDateKey(now)).replace(/-/g, "");
  const stamp = `${cleanDate}-${String(now.getHours()).padStart(2, "0")}${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
  const rand = Math.floor(100 + Math.random() * 900);
  return `RC-${stamp}-${rand}`;
}

function formatMoney(value) {
  return Number(value || 0).toFixed(2);
}

function getCategoryEmoji(cat) {
  return (CATEGORY_META[cat] || CATEGORY_META["其他"]).emoji;
}

function fileToThumb(file, size = 400) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const ratio = Math.min(1, size / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * ratio);
      c.height = Math.round(img.height * ratio);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = reject;
    img.src = url;
  });
}

function PhotoPicker({ value, emoji, onChange }) {
  const pick = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      onChange(await fileToThumb(f));
    } catch {
      /* ignore */
    }
    e.target.value = "";
  };
  return (
    <div className="photo-picker">
      <div className="photo-preview">
        {value ? <img src={value} alt="货品照片" /> : emoji}
      </div>
      <div className="photo-actions">
        <label className="photo-btn">
          📷 {value ? "换一张" : "拍照 / 选图"}
          <input type="file" accept="image/*" onChange={pick} />
        </label>
        {value && (
          <button
            type="button"
            className="photo-btn photo-btn--ghost"
            onClick={() => onChange("")}
          >
            移除
          </button>
        )}
      </div>
    </div>
  );
}

function AuthScreen({ onLoginSuccess }) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [registeredCount, setRegisteredCount] = useState(() => getRegisteredAccountCount());

  const switchMode = (nextMode) => {
    if (mode === nextMode) return;
    setMode(nextMode);
    setErrorMsg("");
    setSuccessMsg("");
    setPassword("");
    setConfirmPassword("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setSuccessMsg("");
    setAuthSubmitting(true);

    try {
      if (mode === "register") {
        const res = await registerLocalAccount({ account, password, confirmPassword });
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
        setRegisteredCount(getRegisteredAccountCount());
        setMode("login");
        setAccount(res.accountName);
        setPassword("");
        setConfirmPassword("");
        setSuccessMsg("🎉 注册成功！请使用刚才设置的密码登录系统");
        return;
      }

      const res = await loginLocalAccount({ account, password });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      onLoginSuccess(res.session);
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="pastel-shell">
      <div className="bg-blob bg-blob-1" aria-hidden="true" />
      <div className="bg-blob bg-blob-2" aria-hidden="true" />
      <div className="bg-blob bg-blob-3" aria-hidden="true" />

      <main className="auth-stage">
        <section className="auth-card" aria-label="本地账号登录与注册">
          <div className="auth-brand">
            <div className="brand-mascot" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
                <path
                  d="M5 14C5 10.6863 7.68629 8 11 8H21C24.3137 8 27 10.6863 27 14V15H5V14Z"
                  fill="#FF8FB1"
                />
                <rect
                  x="7"
                  y="15"
                  width="18"
                  height="11"
                  rx="3.5"
                  fill="#FFFDF9"
                  stroke="#D94F78"
                  strokeWidth="2"
                />
                <path d="M12 20H20" stroke="#57C99F" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="16" cy="6" r="2.5" fill="#FFD166" />
              </svg>
            </div>
            <div>
              <h1 className="brand-title">仓库进出货小本</h1>
              <p className="auth-subtitle">请先登录或注册本地账号后再进入工作台</p>
            </div>
          </div>

          <div className="auth-mode-tabs" role="tablist" aria-label="登录或注册模式切换">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              onClick={() => switchMode("login")}
              className={`auth-mode-btn ${mode === "login" ? "is-active" : ""}`}
            >
              🔑 登录
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              onClick={() => switchMode("register")}
              className={`auth-mode-btn ${mode === "register" ? "is-active" : ""}`}
            >
              ✨ 注册账号
            </button>
          </div>

          {mode === "login" && registeredCount === 0 && !errorMsg && !successMsg && (
            <div className="auth-notice auth-notice--tip">
              🍮 首次使用？请先点上方「注册账号」创建本地登录账号。
            </div>
          )}

          {successMsg && (
            <div className="auth-notice auth-notice--success" role="status">
              {successMsg}
            </div>
          )}

          {errorMsg && (
            <div className="auth-notice auth-notice--error" role="alert">
              ⚠️ {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="auth-form" noValidate>
            <div className="field-group">
              <label className="field-label" htmlFor="auth-account">
                账号名 / 邮箱 *
              </label>
              <input
                id="auth-account"
                type="text"
                autoComplete="username"
                placeholder="例如：xiaodian 或 shop@example.com"
                value={account}
                onChange={(e) => setAccount(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="auth-password">
                登录密码 *
              </label>
              <div className="auth-password-wrap">
                <input
                  id="auth-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  placeholder={mode === "register" ? "至少 6 位，不可含空格" : "请输入注册时设置的密码"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="cute-input cute-input--box auth-password-input"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="auth-eye-btn"
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                >
                  {showPassword ? "🙈" : "👁️"}
                </button>
              </div>
            </div>

            {mode === "register" && (
              <div className="field-group">
                <label className="field-label" htmlFor="auth-confirm-password">
                  确认密码 *
                </label>
                <input
                  id="auth-confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="请再次输入相同密码"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="primary-cute-btn auth-submit-btn"
            >
              {authSubmitting
                ? mode === "register"
                  ? "正在加密保存..."
                  : "正在验证..."
                : mode === "register"
                ? "✨ 立即注册本地账号"
                : "🔑 登录进入仓库"}
            </button>
          </form>

          <p className="auth-footnote">
            🔐 账号与加盐摘要仅保存在当前浏览器本地（localStorage），不上传外部账号数据库。
          </p>
        </section>
      </main>
    </div>
  );
}

function InventoryApp({ currentUser, onLogout }) {
  const [products, setProducts] = useState([]);
  const [logs, setLogs] = useState([]);
  const [bills, setBills] = useState([]);

  const [tab, setTab] = useState("stock"); // "stock" | "add" | "bills" | "logs"
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("全部");
  const [sortBy, setSortBy] = useState("newest"); // "newest" | "lowFirst" | "highMargin"
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [logTypeFilter, setLogTypeFilter] = useState("all"); // "all" | "in" | "out"
  const [expandedBillId, setExpandedBillId] = useState(null);

  // 7日趋势图当前点击选中的日期
  const [selectedTrendDate, setSelectedTrendDate] = useState(() => getLocalDateKey());

  // 排行榜切换状态
  const [rankMetric, setRankMetric] = useState("qty"); // "qty" | "profit"
  const [rankScope, setRankScope] = useState("all"); // "all" | "today"

  // 购物车批量出货 & 电子小票状态
  const [cart, setCart] = useState([]);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [cartDate, setCartDate] = useState(() => getLocalDateKey());
  const [customerName, setCustomerName] = useState("");
  const [activeReceipt, setActiveReceipt] = useState(null);

  // 新增货品表单状态
  const [name, setName] = useState("");
  const [image, setImage] = useState(""); // 建档照片
  const [category, setCategory] = useState("饮料");
  const [stock, setStock] = useState("");
  const [minStock, setMinStock] = useState("5");
  const [costPrice, setCostPrice] = useState("");
  const [sellPrice, setSellPrice] = useState("");
  const [addDate, setAddDate] = useState(() => getLocalDateKey());

  // 单个货品进货 / 出货分开计价弹窗状态
  const [activeAction, setActiveAction] = useState(null);
  const [actionDate, setActionDate] = useState(() => getLocalDateKey());
  const [qtyInput, setQtyInput] = useState("1");
  const [unitPriceInput, setUnitPriceInput] = useState("");
  const [totalAmountInput, setTotalAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");

  // 编辑 / 删除货品弹窗状态
  const [editingProduct, setEditingProduct] = useState(null);
  const [editName, setEditName] = useState("");
  const [editImage, setEditImage] = useState(""); // 编辑照片
  const [editCategory, setEditCategory] = useState("其他");
  const [editMinStock, setEditMinStock] = useState("5");
  const [editCostPrice, setEditCostPrice] = useState("");
  const [editSellPrice, setEditSellPrice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // 修改 / 撤销流水弹窗状态
  const [editingLog, setEditingLog] = useState(null);
  const [editLogDate, setEditLogDate] = useState(() => getLocalDateKey());
  const [editLogType, setEditLogType] = useState("out");
  const [editLogQty, setEditLogQty] = useState("1");
  const [editLogUnitPrice, setEditLogUnitPrice] = useState("");
  const [editLogAmount, setEditLogAmount] = useState("");
  const [editLogNote, setEditLogNote] = useState("");
  const [confirmDeleteLog, setConfirmDeleteLog] = useState(false);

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
    }, 3000);
  };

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

  // =========================================================
  // 购物车批量出货逻辑（支持自选日期）
  // =========================================================
  const handleAddToCart = (product) => {
    const available = Number(product.stock || 0);
    if (available <= 0) {
      showTip("该货品已售罄，无法加入购物车");
      return;
    }

    setCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.qty >= available) {
          showTip(`「${product.name}」最多只能选 ${available} 件（已达库存上限）`);
          return prev;
        }
        showTip(`已加入结账袋：${product.name}（共 ${existing.qty + 1} 件）`);
        return prev.map((c) =>
          c.productId === product.id
            ? {
                ...c,
                qty: c.qty + 1,
                maxStock: available,
                image: product.imageUrl || c.image || null,
              }
            : c
        );
      }

      const defaultSell =
        product.sellPrice != null && !Number.isNaN(Number(product.sellPrice))
          ? Number(product.sellPrice)
          : 0;
      showTip(`已加入结账袋：${product.name}`);
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          category: product.category || "其他",
          image: product.imageUrl || null,
          maxStock: available,
          qty: 1,
          unitPrice: defaultSell,
        },
      ];
    });
  };

  const openCartDrawer = () => {
    setCartDate(getLocalDateKey());
    setCartModalOpen(true);
  };

  const updateCartItemQty = (productId, delta) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.productId !== productId) return c;
          const liveProd = products.find((p) => p.id === productId);
          const maxAllowed = liveProd ? Number(liveProd.stock || 0) : c.maxStock;
          const nextQty = c.qty + delta;
          if (nextQty > maxAllowed) {
            showTip(`当前库存仅剩 ${maxAllowed} 件`);
            return c;
          }
          return { ...c, qty: nextQty, maxStock: maxAllowed };
        })
        .filter((c) => c.qty > 0)
    );
  };

  const updateCartItemPrice = (productId, rawPrice) => {
    const parsed = rawPrice === "" ? 0 : Math.max(0, Number(rawPrice));
    setCart((prev) =>
      prev.map((c) =>
        c.productId === productId ? { ...c, unitPrice: Number.isNaN(parsed) ? 0 : parsed } : c
      )
    );
  };

  const cartTotalQty = cart.reduce((sum, item) => sum + item.qty, 0);
  const cartTotalAmount = cart.reduce((sum, item) => sum + item.qty * Number(item.unitPrice || 0), 0);

  const handleCheckoutCart = async (e) => {
    e.preventDefault();
    if (cart.length === 0) return;

    for (const item of cart) {
      const liveProd = products.find((p) => p.id === item.productId);
      const currentStock = liveProd ? Number(liveProd.stock || 0) : 0;
      if (currentStock < item.qty) {
        showTip(`「${item.name}」库存不足（当前仅剩 ${currentStock} 件），请先调整数量`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const now = new Date();
      const targetDateKey = cartDate || getLocalDateKey(now);
      const timeStr = targetDateKey === getLocalDateKey(now) ? getTimeString(now) : "补录账单";
      const receiptNo = generateReceiptNo(targetDateKey);
      const buyer = customerName.trim() || "门市顾客";
      const batch = writeBatch(db);

      let batchOutQty = 0;
      let batchOutAmount = 0;
      const receiptLines = [];

      cart.forEach((item) => {
        const unitPrice = Number(item.unitPrice || 0);
        const subtotal = Number((item.qty * unitPrice).toFixed(2));
        batchOutQty += item.qty;
        batchOutAmount += subtotal;

        const prodPatch = {
          stock: increment(-item.qty),
          updatedAt: serverTimestamp(),
        };
        if (unitPrice > 0) {
          prodPatch.sellPrice = unitPrice;
        }
        batch.update(doc(db, "products", item.productId), prodPatch);

        const logRef = doc(collection(db, "stock_logs"));
        batch.set(logRef, {
          productId: item.productId,
          productName: item.name,
          category: item.category || "其他",
          type: "out",
          quantity: item.qty,
          unitPrice,
          amount: subtotal,
          note: `小票 ${receiptNo} · ${buyer}`,
          receiptNo,
          buyerName: buyer,
          dateKey: targetDateKey,
          createdAt: serverTimestamp(),
        });

        receiptLines.push({
          name: item.name,
          category: item.category || "其他",
          qty: item.qty,
          unitPrice,
          subtotal,
        });
      });

      const roundedTotal = Number(batchOutAmount.toFixed(2));

      batch.set(
        doc(db, "daily_bills", targetDateKey),
        {
          dateKey: targetDateKey,
          outCount: increment(batchOutQty),
          outAmount: increment(roundedTotal),
          moveCount: increment(cart.length),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();

      setActiveReceipt({
        receiptNo,
        dateKey: targetDateKey,
        timeStr,
        buyer,
        items: receiptLines,
        totalQty: batchOutQty,
        totalAmount: roundedTotal,
      });

      setCart([]);
      setCustomerName("");
      setCartModalOpen(false);
      showTip(`结账成功！已计入 ${targetDateKey} 账单并生成小票`);
    } catch (err) {
      console.error(err);
      showTip("批量结账失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const openReceiptFromLog = (targetLog) => {
    if (!targetLog.receiptNo) return;
    const sameReceiptLogs = logs.filter((l) => l.receiptNo === targetLog.receiptNo);
    const items = sameReceiptLogs.map((l) => ({
      name: l.productName,
      category: l.category || "其他",
      qty: Number(l.quantity || 1),
      unitPrice: Number(l.unitPrice || 0),
      subtotal: Number(l.amount || 0),
    }));
    const totalQty = items.reduce((s, i) => s + i.qty, 0);
    const totalAmount = items.reduce((s, i) => s + i.subtotal, 0);

    setActiveReceipt({
      receiptNo: targetLog.receiptNo,
      dateKey: targetLog.dateKey || getLocalDateKey(),
      timeStr: "",
      buyer: targetLog.buyerName || "门市顾客",
      items,
      totalQty,
      totalAmount,
    });
  };

  const handleCopyReceiptText = async () => {
    if (!activeReceipt) return;
    const itemLines = activeReceipt.items
      .map(
        (it, idx) =>
          `${idx + 1}. ${it.name} × ${it.qty}  (@${formatMoney(it.unitPrice)}) = ${formatMoney(
            it.subtotal
          )}`
      )
      .join("\n");

    const text = [
      `🧁 仓库小店 · 电子购物小票`,
      `单号：${activeReceipt.receiptNo}`,
      `日期：${activeReceipt.dateKey} ${activeReceipt.timeStr}`,
      `顾客：${activeReceipt.buyer}`,
      `------------------------`,
      itemLines,
      `------------------------`,
      `共 ${activeReceipt.totalQty} 件 | 合计：${formatMoney(activeReceipt.totalAmount)}`,
      `谢谢惠顾，欢迎下次再来 ✨`,
    ].join("\n");

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showTip("已复制电子小票内容，可直接粘贴发给顾客！");
      } else {
        showTip("当前浏览器不支持自动复制");
      }
    } catch {
      showTip("复制失败，请检查剪贴板权限");
    }
  };

  // =========================================================
  // 单品进出货弹窗逻辑（支持自选记账日期）
  // =========================================================
  const populateActionPricing = (product, type, qtyValue = 1) => {
    const rawDefault = type === "in" ? product.costPrice : product.sellPrice;
    const defaultPrice = rawDefault != null ? Number(rawDefault) : null;
    const hasValidPrice =
      defaultPrice !== null && !Number.isNaN(defaultPrice) && defaultPrice >= 0;

    setUnitPriceInput(hasValidPrice ? String(defaultPrice) : "");
    setTotalAmountInput(hasValidPrice ? (qtyValue * defaultPrice).toFixed(2) : "");
  };

  const openStockModal = (product, type) => {
    const initialQty = 1;
    setActiveAction({ product, type });
    setActionDate(getLocalDateKey());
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

  // =========================================================
  // 编辑 / 删除货品逻辑
  // =========================================================
  const openEditModal = (product) => {
    setEditingProduct(product);
    setEditName(product.name || "");
    setEditImage(product.imageUrl || "");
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
        imageUrl: editImage || null,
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

  // =========================================================
  // 修改 / 撤销误记流水逻辑（支持修改日期并跨天冲正账单）
  // =========================================================
  const openEditLogModal = (log) => {
    setEditingLog(log);
    setEditLogDate(log.dateKey || getLocalDateKey());
    setEditLogType(log.type === "in" ? "in" : "out");
    setEditLogQty(String(log.quantity || 1));
    setEditLogUnitPrice(log.unitPrice != null ? String(log.unitPrice) : "");
    setEditLogAmount(log.amount != null ? String(log.amount) : "");
    setEditLogNote(log.note || "");
    setConfirmDeleteLog(false);
  };

  const updateEditLogQty = (val) => {
    setEditLogQty(val);
    const q = Number(val);
    const p = Number(editLogUnitPrice);
    if (
      Number.isInteger(q) &&
      q > 0 &&
      editLogUnitPrice.trim() !== "" &&
      !Number.isNaN(p) &&
      p >= 0
    ) {
      setEditLogAmount((q * p).toFixed(2));
    }
  };

  const handleEditLogPriceChange = (val) => {
    setEditLogUnitPrice(val);
    const q = Number(editLogQty);
    const p = Number(val);
    if (val.trim() === "") {
      setEditLogAmount("");
      return;
    }
    if (Number.isInteger(q) && q > 0 && !Number.isNaN(p) && p >= 0) {
      setEditLogAmount((q * p).toFixed(2));
    }
  };

  const handleSaveEditLog = async (e) => {
    e.preventDefault();
    if (!editingLog) return;

    const newQty = Number(editLogQty);
    const newUnitPrice = editLogUnitPrice.trim() === "" ? null : Number(editLogUnitPrice);
    const newAmount = editLogAmount.trim() === "" ? 0 : Number(editLogAmount);

    if (!Number.isInteger(newQty) || newQty <= 0) {
      showTip("数量必须是大于 0 的整数");
      return;
    }
    if (newUnitPrice !== null && (Number.isNaN(newUnitPrice) || newUnitPrice < 0)) {
      showTip("单价不能为负数");
      return;
    }
    if (Number.isNaN(newAmount) || newAmount < 0) {
      showTip("金额不能为负数");
      return;
    }

    const oldQty = Number(editingLog.quantity || 0);
    const oldAmount = Number(editingLog.amount || 0);
    const oldType = editingLog.type === "in" ? "in" : "out";
    const oldDateKey = editingLog.dateKey || getLocalDateKey();
    const newDateKey = editLogDate || oldDateKey;

    const linkedProduct = editingLog.productId
      ? products.find((p) => p.id === editingLog.productId)
      : null;

    const revertStockDelta = oldType === "in" ? -oldQty : oldQty;
    const applyStockDelta = editLogType === "in" ? newQty : -newQty;
    const netStockDelta = revertStockDelta + applyStockDelta;

    if (linkedProduct && Number(linkedProduct.stock || 0) + netStockDelta < 0) {
      showTip(
        `库存不足以按此修改扣减！改后库存将变为 ${
          Number(linkedProduct.stock || 0) + netStockDelta
        }`
      );
      return;
    }

    setSubmitting(true);
    try {
      const batch = writeBatch(db);
      const roundedNewAmt = Number(newAmount.toFixed(2));

      // 1. 更新流水本身（含新日期）
      batch.update(doc(db, "stock_logs", editingLog.id), {
        dateKey: newDateKey,
        type: editLogType,
        quantity: newQty,
        unitPrice: newUnitPrice,
        amount: editLogAmount.trim() === "" ? null : roundedNewAmt,
        note: editLogNote.trim() || (editLogType === "in" ? "进货补库" : "出货/售出"),
        updatedAt: serverTimestamp(),
      });

      // 2. 更新关联货品库存
      if (linkedProduct && netStockDelta !== 0) {
        batch.update(doc(db, "products", linkedProduct.id), {
          stock: increment(netStockDelta),
          updatedAt: serverTimestamp(),
        });
      }

      // 3. 更新每日唯一账单（支持同一天修改，也支持改日期跨天冲正）
      if (oldDateKey === newDateKey) {
        const billPatch = { updatedAt: serverTimestamp() };
        if (oldType === editLogType) {
          const diffQty = newQty - oldQty;
          const diffAmt = Number((roundedNewAmt - oldAmount).toFixed(2));
          if (editLogType === "in") {
            billPatch.inCount = increment(diffQty);
            billPatch.inAmount = increment(diffAmt);
          } else {
            billPatch.outCount = increment(diffQty);
            billPatch.outAmount = increment(diffAmt);
          }
        } else if (oldType === "in") {
          billPatch.inCount = increment(-oldQty);
          billPatch.inAmount = increment(-oldAmount);
          billPatch.outCount = increment(newQty);
          billPatch.outAmount = increment(roundedNewAmt);
        } else {
          billPatch.outCount = increment(-oldQty);
          billPatch.outAmount = increment(-oldAmount);
          billPatch.inCount = increment(newQty);
          billPatch.inAmount = increment(roundedNewAmt);
        }
        batch.set(doc(db, "daily_bills", newDateKey), billPatch, { merge: true });
      } else {
        // 跨天修改：从旧日期账单减掉，加到新日期账单
        const oldBillRollback =
          oldType === "in"
            ? {
                inCount: increment(-oldQty),
                inAmount: increment(-oldAmount),
                moveCount: increment(-1),
                updatedAt: serverTimestamp(),
              }
            : {
                outCount: increment(-oldQty),
                outAmount: increment(-oldAmount),
                moveCount: increment(-1),
                updatedAt: serverTimestamp(),
              };

        const newBillApply =
          editLogType === "in"
            ? {
                dateKey: newDateKey,
                inCount: increment(newQty),
                inAmount: increment(roundedNewAmt),
                moveCount: increment(1),
                updatedAt: serverTimestamp(),
              }
            : {
                dateKey: newDateKey,
                outCount: increment(newQty),
                outAmount: increment(roundedNewAmt),
                moveCount: increment(1),
                updatedAt: serverTimestamp(),
              };

        batch.set(doc(db, "daily_bills", oldDateKey), oldBillRollback, { merge: true });
        batch.set(doc(db, "daily_bills", newDateKey), newBillApply, { merge: true });
      }

      await batch.commit();
      setEditingLog(null);
      showTip(`已修正记录并自动重算库存与账单（${editingLog.productName}）`);
    } catch (err) {
      console.error(err);
      showTip("修改记录失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevertAndDeleteLog = async (targetLog) => {
    if (!targetLog) return;

    const oldQty = Number(targetLog.quantity || 0);
    const oldAmount = Number(targetLog.amount || 0);
    const oldType = targetLog.type === "in" ? "in" : "out";
    const linkedProduct = targetLog.productId
      ? products.find((p) => p.id === targetLog.productId)
      : null;

    const revertStockDelta = oldType === "in" ? -oldQty : oldQty;

    if (linkedProduct && Number(linkedProduct.stock || 0) + revertStockDelta < 0) {
      showTip("当前剩余库存不足，无法直接撤销该笔入库记录");
      return;
    }

    setSubmitting(true);
    try {
      const batch = writeBatch(db);

      batch.delete(doc(db, "stock_logs", targetLog.id));

      if (linkedProduct && revertStockDelta !== 0) {
        batch.update(doc(db, "products", linkedProduct.id), {
          stock: increment(revertStockDelta),
          updatedAt: serverTimestamp(),
        });
      }

      const billDateKey = targetLog.dateKey || getLocalDateKey();
      const billRollback =
        oldType === "in"
          ? {
              inCount: increment(-oldQty),
              inAmount: increment(-oldAmount),
              moveCount: increment(-1),
              updatedAt: serverTimestamp(),
            }
          : {
              outCount: increment(-oldQty),
              outAmount: increment(-oldAmount),
              moveCount: increment(-1),
              updatedAt: serverTimestamp(),
            };

      batch.set(doc(db, "daily_bills", billDateKey), billRollback, { merge: true });

      await batch.commit();
      setEditingLog(null);
      setConfirmDeleteLog(false);
      showTip(`已撤销该笔记录，库存与账单已自动还原`);
    } catch (err) {
      console.error(err);
      showTip("撤销失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  // =========================================================
  // 新增货品与单品进出货确认（支持自选日期）
  // =========================================================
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
      const targetDateKey = addDate || getLocalDateKey();
      const batch = writeBatch(db);

      const newProductRef = doc(collection(db, "products"));
      batch.set(newProductRef, {
        name: cleanName,
        imageUrl: image || null,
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
        const newLogRef = doc(collection(db, "stock_logs"));
        batch.set(newLogRef, {
          productId: newProductRef.id,
          productName: cleanName,
          category,
          type: "in",
          quantity: initStock,
          unitPrice: parsedCost,
          amount: initInAmount > 0 ? initInAmount : null,
          note: "初始建档入库",
          dateKey: targetDateKey,
          createdAt: serverTimestamp(),
        });
      }

      const billRef = doc(db, "daily_bills", targetDateKey);
      batch.set(
        billRef,
        {
          dateKey: targetDateKey,
          inCount: increment(initStock > 0 ? initStock : 0),
          inAmount: increment(initInAmount),
          moveCount: increment(initStock > 0 ? 1 : 0),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      await batch.commit();

      setName("");
      setImage("");
      setCategory("饮料");
      setStock("");
      setMinStock("5");
      setCostPrice("");
      setSellPrice("");
      setAddDate(getLocalDateKey());
      setSelectedCategory("全部");
      setTab("stock");
      showTip(`已新增货品：${cleanName}（记入 ${targetDateKey}）`);
    } catch (err) {
      console.error(err);
      showTip("新增失败，请检查网络或 Firestore 规则");
    } finally {
      setSubmitting(false);
    }
  };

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
      const targetDateKey = actionDate || getLocalDateKey();
      const itemCategory = product.category || "其他";
      const delta = type === "in" ? qty : -qty;
      const roundedAmount = Number(parsedTotalAmount.toFixed(2));

      const batch = writeBatch(db);

      const productPatch = {
        stock: increment(delta),
        updatedAt: serverTimestamp(),
      };
      if (parsedUnitPrice !== null) {
        if (type === "in") productPatch.costPrice = parsedUnitPrice;
        if (type === "out") productPatch.sellPrice = parsedUnitPrice;
      }
      batch.update(doc(db, "products", product.id), productPatch);

      const newLogRef = doc(collection(db, "stock_logs"));
      batch.set(newLogRef, {
        productId: product.id,
        productName: product.name,
        category: itemCategory,
        type,
        quantity: qty,
        unitPrice: parsedUnitPrice,
        amount: totalAmountInput.trim() === "" ? null : roundedAmount,
        note: noteInput.trim() || (type === "in" ? "进货补库" : "出货/售出"),
        dateKey: targetDateKey,
        createdAt: serverTimestamp(),
      });

      const billUpdate =
        type === "in"
          ? {
              dateKey: targetDateKey,
              inCount: increment(qty),
              inAmount: increment(roundedAmount),
              moveCount: increment(1),
              updatedAt: serverTimestamp(),
            }
          : {
              dateKey: targetDateKey,
              outCount: increment(qty),
              outAmount: increment(roundedAmount),
              moveCount: increment(1),
              updatedAt: serverTimestamp(),
            };
      batch.set(doc(db, "daily_bills", targetDateKey), billUpdate, { merge: true });

      await batch.commit();

      setActiveAction(null);
      setQtyInput("1");
      setUnitPriceInput("");
      setTotalAmountInput("");
      setNoteInput("");
      showTip(
        type === "in"
          ? `已记进货 +${qty}（${product.name} · ${targetDateKey}）`
          : `已记出货 -${qty}（${product.name} · ${targetDateKey}）`
      );
    } catch (err) {
      console.error(err);
      showTip("操作失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  // 一键生成低库存补货清单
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

  // 统计指标
  const inStockProductsCount = products.filter((p) => Number(p.stock) > 0).length;
  const totalStockUnits = products.reduce(
    (sum, p) => sum + Math.max(0, Number(p.stock) || 0),
    0
  );
  const lowStockCount = products.filter((p) => Number(p.stock) <= (p.minStock ?? 5)).length;
  const totalInventoryCostValue = products.reduce((sum, p) => {
    const qty = Math.max(0, Number(p.stock) || 0);
    const cost = p.costPrice != null ? Number(p.costPrice) : 0;
    return sum + qty * (Number.isNaN(cost) ? 0 : cost);
  }, 0);

  const categoryCounts = {
    全部: products.length,
    零食: products.filter((p) => (p.category || "其他") === "零食").length,
    饮料: products.filter((p) => (p.category || "其他") === "饮料").length,
    日用品: products.filter((p) => (p.category || "其他") === "日用品").length,
    其他: products.filter((p) => !CATEGORIES.slice(0, 3).includes(p.category)).length,
  };

  const filteredProducts = products
    .filter((p) => {
      const matchName = (p.name || "").toLowerCase().includes(search.trim().toLowerCase());
      const matchCategory =
        selectedCategory === "全部" ? true : (p.category || "其他") === selectedCategory;
      const matchLow = onlyLowStock ? Number(p.stock) <= (p.minStock ?? 5) : true;
      return matchName && matchCategory && matchLow;
    })
    .sort((a, b) => {
      if (sortBy === "lowFirst") {
        return Number(a.stock || 0) - Number(b.stock || 0);
      }
      if (sortBy === "highMargin") {
        const marginA =
          a.sellPrice != null && a.costPrice != null
            ? Number(a.sellPrice) - Number(a.costPrice)
            : -Infinity;
        const marginB =
          b.sellPrice != null && b.costPrice != null
            ? Number(b.sellPrice) - Number(b.costPrice)
            : -Infinity;
        return marginB - marginA;
      }
      return 0;
    });

  const filteredLogs = logs.filter((log) =>
    logTypeFilter === "all" ? true : log.type === logTypeFilter
  );

  const todayKey = getLocalDateKey();
  const yesterdayKey = getOffsetDateKey(-1);
  const todayBill = bills.find((b) => b.id === todayKey || b.dateKey === todayKey);
  const todayOutAmount = Number(todayBill?.outAmount || 0);
  const todayInAmount = Number(todayBill?.inAmount || 0);

  // =========================================================
  // 近 7 日收支趋势图数据聚合
  // =========================================================
  const billMap = new Map(bills.map((b) => [b.dateKey || b.id, b]));
  const last7Keys = getLastNDaysKeys(7);
  const trend7Days = last7Keys.map((dk) => {
    const found = billMap.get(dk);
    const outAmt = Number(found?.outAmount || 0);
    const inAmt = Number(found?.inAmount || 0);
    return {
      dateKey: dk,
      shortLabel: dk.slice(5),
      outAmt,
      inAmt,
      netAmt: outAmt - inAmt,
    };
  });

  const maxTrendVal = Math.max(10, ...trend7Days.map((d) => Math.max(d.outAmt, d.inAmt)));
  const week7OutTotal = trend7Days.reduce((s, d) => s + d.outAmt, 0);
  const week7InTotal = trend7Days.reduce((s, d) => s + d.inAmt, 0);
  const week7NetTotal = week7OutTotal - week7InTotal;

  const activeTrendDay =
    trend7Days.find((d) => d.dateKey === selectedTrendDate) ||
    trend7Days[trend7Days.length - 1];

  // 最畅销 & 最赚钱排行榜计算
  const productMap = new Map(products.map((p) => [p.id, p]));
  const salesStatsMap = new Map();

  logs.forEach((log) => {
    if (log.type !== "out") return;
    if (rankScope === "today" && log.dateKey !== todayKey) return;

    const key = log.productId || log.productName || "unknown";
    const matchedProd = log.productId ? productMap.get(log.productId) : null;
    const qty = Number(log.quantity || 0);
    const revenue =
      log.amount != null
        ? Number(log.amount)
        : log.unitPrice != null
        ? qty * Number(log.unitPrice)
        : 0;
    const unitCost = matchedProd?.costPrice != null ? Number(matchedProd.costPrice) : 0;
    const estProfit = revenue - qty * (Number.isNaN(unitCost) ? 0 : unitCost);

    const prev = salesStatsMap.get(key) || {
      key,
      name: matchedProd?.name || log.productName || "未命名货品",
      category: matchedProd?.category || log.category || "其他",
      currentStock: matchedProd ? Number(matchedProd.stock || 0) : null,
      totalQty: 0,
      totalRevenue: 0,
      totalProfit: 0,
      orderCount: 0,
    };

    prev.totalQty += qty;
    prev.totalRevenue += revenue;
    prev.totalProfit += estProfit;
    prev.orderCount += 1;
    salesStatsMap.set(key, prev);
  });

  const rankedItems = Array.from(salesStatsMap.values())
    .sort((a, b) =>
      rankMetric === "qty" ? b.totalQty - a.totalQty : b.totalProfit - a.totalProfit
    )
    .slice(0, 5);

  const topRankValue =
    rankedItems.length > 0
      ? Math.max(1, rankMetric === "qty" ? rankedItems[0].totalQty : rankedItems[0].totalProfit)
      : 1;

  const allTimeSoldIds = new Set(
    logs.filter((l) => l.type === "out" && l.productId).map((l) => l.productId)
  );
  const zeroSalesProducts = products.filter(
    (p) => Number(p.stock || 0) > 0 && !allTimeSoldIds.has(p.id)
  );

  // 弹窗预览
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

  const navItems = [
    { key: "stock", icon: "🧺", label: "库存" },
    { key: "add", icon: "✨", label: "建档" },
    { key: "bills", icon: "🧾", label: "账单" },
    { key: "logs", icon: "📝", label: "流水" },
  ];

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
              <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
                <path
                  d="M5 14C5 10.6863 7.68629 8 11 8H21C24.3137 8 27 10.6863 27 14V15H5V14Z"
                  fill="#FF8FB1"
                />
                <rect
                  x="7"
                  y="15"
                  width="18"
                  height="11"
                  rx="3.5"
                  fill="#FFFDF9"
                  stroke="#D94F78"
                  strokeWidth="2"
                />
                <path d="M12 20H20" stroke="#57C99F" strokeWidth="2.4" strokeLinecap="round" />
                <circle cx="16" cy="6" r="2.5" fill="#FFD166" />
              </svg>
            </div>
            <div>
              <div className="brand-title-row">
                <h1 className="brand-title">仓库进出货小本</h1>
                <span className="live-sync-pill">
                  <span className="live-dot" />
                  云端实时同步
                </span>
              </div>
              <p className="brand-subtitle">奶油记账 · 批量结账出小票</p>
            </div>
          </div>

          <div className="header-right-tools">
            <nav className="desktop-nav" aria-label="桌面主导航">
              {navItems.map((n) => (
                <button
                  key={n.key}
                  type="button"
                  onClick={() => setTab(n.key)}
                  className={`desktop-nav-btn ${tab === n.key ? "is-active" : ""}`}
                >
                  <span>{n.icon}</span>
                  <span>{n.label}</span>
                </button>
              ))}
            </nav>
            <span className="today-pill">📅 {todayKey}</span>
            <div className="user-session-group">
              <span className="user-pill" title={currentUser.accountName}>
                👤 {currentUser.accountName}
              </span>
              <button type="button" onClick={onLogout} className="logout-pill-btn">
                退出登录
              </button>
            </div>
          </div>
        </header>

        {/* 轻提示 Toast */}
        {message && (
          <div className="toast-banner" role="status">
            <span>🍓</span>
            <span>{message}</span>
          </div>
        )}

        {/* 顶部马卡龙汇总看板 */}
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

          <div className="summary-card summary-card--lavender">
            <div className="summary-label">🏷️ 在库成本估值</div>
            <div className="summary-value">{formatMoney(totalInventoryCostValue)}</div>
            <div className="summary-sub">按当前库存 × 进货单价估算</div>
          </div>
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

            <div className="toolbar-wrap">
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

                <select
                  aria-label="排序方式"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="sort-select"
                >
                  <option value="newest">最新建档</option>
                  <option value="lowFirst">库存从少到多</option>
                  <option value="highMargin">单件毛利最高</option>
                </select>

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
            </div>

            {filteredProducts.length === 0 ? (
              <div className="empty-card">
                <div className="empty-emoji">🫧</div>
                <div className="empty-title">当前条件下还没有货品哦</div>
                <div className="empty-desc">
                  可以切换分类胶囊、清空搜索，或点「建档」新增货品。
                </div>
              </div>
            ) : (
              <div className="product-grid">
                {filteredProducts.map((item) => {
                  const currentStock = Number(item.stock) || 0;
                  const threshold = Number(item.minStock ?? 5);
                  const isLow = currentStock <= threshold;
                  const itemCat = CATEGORIES.includes(item.category) ? item.category : "其他";
                  const targetFull = Math.max(threshold * 2, 10);
                  const fillPercent = Math.min(100, Math.round((currentStock / targetFull) * 100));
                  const unitMargin =
                    item.sellPrice != null && item.costPrice != null
                      ? Number(item.sellPrice) - Number(item.costPrice)
                      : null;
                  const inCartItem = cart.find((c) => c.productId === item.id);

                  return (
                    <article
                      key={item.id}
                      className={`product-card ${isLow ? "product-card--low" : ""}`}
                    >
                      <div className={`product-media product-media--${itemCat}`}>
                        {item.imageUrl ? (
                          <img src={item.imageUrl} alt={item.name} loading="lazy" />
                        ) : (
                          <div className="product-media-ph">{getCategoryEmoji(itemCat)}</div>
                        )}
                        {isLow && (
                          <span className="media-flag">
                            {currentStock === 0 ? "已售罄" : "快缺货"}
                          </span>
                        )}
                      </div>

                      <div className="product-info">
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

                        <div
                          className={`stock-meter-wrap ${
                            currentStock === 0 ? "stock-meter-wrap--empty" : ""
                          }`}
                        >
                          <div className="stock-meter-top">
                            <span>
                              当前库存 <strong>{currentStock}</strong> 件
                            </span>
                            <span>提醒线 {threshold}</span>
                          </div>
                          <div className="stock-bar-track">
                            <div
                              className={`stock-bar-fill ${
                                currentStock === 0
                                  ? "stock-bar-fill--out"
                                  : isLow
                                  ? "stock-bar-fill--low"
                                  : ""
                              }`}
                              style={{
                                width: `${currentStock === 0 ? 100 : Math.max(8, fillPercent)}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="price-tags-row">
                          <span className="price-tag price-tag--in">
                            进价 {item.costPrice != null ? formatMoney(item.costPrice) : "-"}
                          </span>
                          <span className="price-tag price-tag--out">
                            售价 {item.sellPrice != null ? formatMoney(item.sellPrice) : "-"}
                          </span>
                          {unitMargin !== null && (
                            <span className="price-tag price-tag--margin">
                              赚{" "}
                              {unitMargin >= 0
                                ? `+${formatMoney(unitMargin)}`
                                : formatMoney(unitMargin)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="product-actions-row--3">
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
                        <button
                          type="button"
                          onClick={() => handleAddToCart(item)}
                          disabled={currentStock <= 0}
                          className={`cart-add-btn ${inCartItem ? "in-cart" : ""}`}
                          title="加入购物车批量结账出小票"
                        >
                          <span>🛒</span>
                          <span>{inCartItem ? `已选 ${inCartItem.qty}` : "加袋"}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 标签 2：新增货品建档（支持自选建档日期） */}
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
              <span className="field-label">货品照片（选填）</span>
              <PhotoPicker value={image} emoji={getCategoryEmoji(category)} onChange={setImage} />
            </div>

            <div className="field-group">
              <span className="field-label">分类货架（点选胶囊）</span>
              <div className="category-pills">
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

            <div className="field-group">
              <label className="field-label" htmlFor="add-date">
                📅 建档入库日期（默认今天，可补录历史日期）
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="add-date"
                  type="date"
                  value={addDate}
                  onChange={(e) => setAddDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
                <button
                  type="button"
                  onClick={() => setAddDate(todayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => setAddDate(yesterdayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  昨天
                </button>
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

        {/* 标签 3：7日趋势图 + 排行榜 + 每日账单 */}
        {tab === "bills" && (
          <div>
            {/* 📊 近 7 日收支趋势图 */}
            <section className="trend-section" aria-label="近7日收支趋势">
              <div className="trend-header">
                <div className="trend-title-wrap">
                  <h2 className="trend-title">📊 近 7 日收支走势图</h2>
                  <span className="trend-subtitle">
                    点击任意柱子查看当天明细（支持补录历史日期自动汇总）
                  </span>
                </div>
              </div>

              <div className="trend-kpis">
                <div className="trend-kpi-box">
                  <div className="trend-kpi-label">7日总出货</div>
                  <div className="trend-kpi-val trend-kpi-val--out">
                    +{formatMoney(week7OutTotal)}
                  </div>
                </div>
                <div className="trend-kpi-box">
                  <div className="trend-kpi-label">7日总进货</div>
                  <div className="trend-kpi-val trend-kpi-val--in">
                    -{formatMoney(week7InTotal)}
                  </div>
                </div>
                <div className="trend-kpi-box">
                  <div className="trend-kpi-label">7日净收支</div>
                  <div
                    className={`trend-kpi-val ${
                      week7NetTotal >= 0 ? "trend-kpi-val--out" : "trend-kpi-val--in"
                    }`}
                  >
                    {week7NetTotal >= 0
                      ? `+${formatMoney(week7NetTotal)}`
                      : formatMoney(week7NetTotal)}
                  </div>
                </div>
              </div>

              <div className="trend-legend">
                <span className="legend-item">
                  <span className="legend-dot legend-dot--out" />
                  出货营收
                </span>
                <span className="legend-item">
                  <span className="legend-dot legend-dot--in" />
                  进货成本
                </span>
              </div>

              <div className="trend-chart-grid">
                {trend7Days.map((day) => {
                  const outHeight =
                    day.outAmt > 0
                      ? Math.max(10, Math.round((day.outAmt / maxTrendVal) * 86))
                      : 4;
                  const inHeight =
                    day.inAmt > 0
                      ? Math.max(10, Math.round((day.inAmt / maxTrendVal) * 86))
                      : 4;
                  const isToday = day.dateKey === todayKey;
                  const isSelected = activeTrendDay?.dateKey === day.dateKey;

                  return (
                    <button
                      key={day.dateKey}
                      type="button"
                      onClick={() => setSelectedTrendDate(day.dateKey)}
                      className={`trend-day-col ${isSelected ? "is-selected" : ""}`}
                    >
                      <div className="trend-bars-stage">
                        <div
                          className="trend-bar trend-bar--out"
                          style={{ height: `${outHeight}px` }}
                          title={`出货: ${formatMoney(day.outAmt)}`}
                        />
                        <div
                          className="trend-bar trend-bar--in"
                          style={{ height: `${inHeight}px` }}
                          title={`进货: ${formatMoney(day.inAmt)}`}
                        />
                      </div>
                      <span className={`trend-day-label ${isToday ? "is-today" : ""}`}>
                        {isToday ? "今天" : day.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeTrendDay && (
                <div className="trend-selected-detail">
                  <span>
                    📅 <strong>{activeTrendDay.dateKey}</strong>
                  </span>
                  <span>
                    出货{" "}
                    <strong style={{ color: "var(--macaron-peach-deep)" }}>
                      +{formatMoney(activeTrendDay.outAmt)}
                    </strong>{" "}
                    · 进货{" "}
                    <strong style={{ color: "var(--macaron-mint-deep)" }}>
                      -{formatMoney(activeTrendDay.inAmt)}
                    </strong>{" "}
                    · 净收支{" "}
                    <strong>
                      {activeTrendDay.netAmt >= 0
                        ? `+${formatMoney(activeTrendDay.netAmt)}`
                        : formatMoney(activeTrendDay.netAmt)}
                    </strong>
                  </span>
                </div>
              )}
            </section>

            {/* 🏆 最畅销 & 最赚钱排行榜 */}
            <section className="ranking-section" aria-label="最畅销排行榜">
              <div className="ranking-header">
                <div className="ranking-title-group">
                  <h2 className="ranking-title">
                    {rankMetric === "qty" ? "🏆 最畅销货品榜" : "💎 最赚钱货品榜"}
                  </h2>
                </div>

                <div className="ranking-controls">
                  <div className="rank-tab-group">
                    <button
                      type="button"
                      onClick={() => setRankMetric("qty")}
                      className={`rank-tab-btn ${rankMetric === "qty" ? "is-active" : ""}`}
                    >
                      🔥 按销量
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankMetric("profit")}
                      className={`rank-tab-btn ${
                        rankMetric === "profit" ? "is-active is-profit" : ""
                      }`}
                    >
                      💰 按毛利
                    </button>
                  </div>

                  <div className="rank-tab-group">
                    <button
                      type="button"
                      onClick={() => setRankScope("all")}
                      className={`rank-tab-btn ${rankScope === "all" ? "is-active" : ""}`}
                    >
                      全部累计
                    </button>
                    <button
                      type="button"
                      onClick={() => setRankScope("today")}
                      className={`rank-tab-btn ${rankScope === "today" ? "is-active" : ""}`}
                    >
                      今日
                    </button>
                  </div>
                </div>
              </div>

              {rankedItems.length === 0 ? (
                <div className="empty-desc" style={{ padding: "12px 4px", textAlign: "center" }}>
                  {rankScope === "today"
                    ? "今天还没有出货记录哦，卖出一单就能上榜～"
                    : "暂无出货数据，记录出货后自动生成畅销排行榜！"}
                </div>
              ) : (
                <div className="ranking-list">
                  {rankedItems.map((item, idx) => {
                    const rankNo = idx + 1;
                    const primaryVal =
                      rankMetric === "qty" ? item.totalQty : Math.max(0, item.totalProfit);
                    const barWidth = Math.max(8, Math.round((primaryVal / topRankValue) * 100));

                    return (
                      <div
                        key={item.key}
                        className={`rank-item ${rankNo === 1 ? "rank-item--top1" : ""}`}
                      >
                        <div className="rank-item-top">
                          <div className="rank-item-left">
                            <span
                              className={`rank-medal ${
                                rankNo <= 3 ? `rank-medal--${rankNo}` : ""
                              }`}
                            >
                              {rankNo === 1 ? "👑" : rankNo}
                            </span>
                            <span className="rank-item-name">{item.name}</span>
                            <span className={`badge-pill badge-cat--${item.category}`}>
                              {getCategoryEmoji(item.category)} {item.category}
                            </span>
                          </div>

                          <span
                            className={`rank-item-stat ${
                              rankMetric === "profit" ? "rank-item-stat--profit" : ""
                            }`}
                          >
                            {rankMetric === "qty"
                              ? `售出 ${item.totalQty} 件`
                              : `毛利 ${item.totalProfit >= 0 ? "+" : ""}${formatMoney(
                                  item.totalProfit
                                )}`}
                          </span>
                        </div>

                        <div className="rank-bar-track">
                          <div
                            className={`rank-bar-fill ${
                              rankMetric === "profit" ? "rank-bar-fill--profit" : ""
                            }`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>

                        <div className="rank-item-sub">
                          <span>
                            出货 {item.orderCount} 单 · 营收 {formatMoney(item.totalRevenue)}
                          </span>
                          <span>
                            {item.currentStock !== null
                              ? `当前余货 ${item.currentStock} 件`
                              : "已归档货品"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {zeroSalesProducts.length > 0 && (
                <div className="slow-moving-tip">
                  ❄️ 滞销提醒：目前有 <strong>{zeroSalesProducts.length}</strong> 款在库货品尚未出过货（如{" "}
                  {zeroSalesProducts
                    .slice(0, 2)
                    .map((p) => p.name)
                    .join("、")}
                  {zeroSalesProducts.length > 2 ? " 等" : ""}），可留意陈列或搭配促销。
                </div>
              )}
            </section>

            {/* 每日唯一账单卡片 */}
            <div className="bills-grid">
              {bills.length === 0 ? (
                <div className="empty-card" style={{ gridColumn: "1 / -1" }}>
                  <div className="empty-emoji">🧾</div>
                  <div className="empty-title">暂无日期账单</div>
                  <div className="empty-desc">发生进货或出货后会自动汇总到对应日期账单。</div>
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
                  const totalFlow = outAmt + inAmt;
                  const outPercent = totalFlow > 0 ? Math.round((outAmt / totalFlow) * 100) : 50;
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

                      {totalFlow > 0 && (
                        <div className="ratio-bar" title={`出货占比 ${outPercent}%`}>
                          <div className="ratio-bar-out" style={{ width: `${outPercent}%` }} />
                          <div className="ratio-bar-in" style={{ width: `${100 - outPercent}%` }} />
                        </div>
                      )}

                      <div className="bill-footer">
                        <span
                          className={`net-pill ${
                            netCashflow >= 0 ? "net-pill--pos" : "net-pill--neg"
                          }`}
                        >
                          净收支{" "}
                          {netCashflow >= 0
                            ? `+${formatMoney(netCashflow)}`
                            : formatMoney(netCashflow)}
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
                                  <strong>
                                    {dl.type === "in" ? `+${dl.quantity}` : `-${dl.quantity}`}
                                  </strong>{" "}
                                  {dl.productName}
                                </span>
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <span
                                    className={
                                      dl.type === "in"
                                        ? "log-amount-text--in"
                                        : "log-amount-text--out"
                                    }
                                    style={{ fontWeight: 800 }}
                                  >
                                    {dl.amount != null
                                      ? `${dl.type === "in" ? "进" : "出"} ${formatMoney(dl.amount)}`
                                      : dl.note || "-"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openEditLogModal(dl)}
                                    className="log-mini-btn"
                                    style={{ padding: "2px 8px", fontSize: 11 }}
                                  >
                                    ✎ 改
                                  </button>
                                </div>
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
                <div className="empty-desc">
                  去库存页点「+ 进货」「- 出货」或「🛒 加袋」即可生成记录。
                </div>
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

                      <div className="log-actions-bar">
                        {log.receiptNo && (
                          <button
                            type="button"
                            onClick={() => openReceiptFromLog(log)}
                            className="log-mini-btn"
                          >
                            🧾 查看小票
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditLogModal(log)}
                          className="log-mini-btn"
                        >
                          ✎ 记错了修改
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 悬浮购物车结账条 */}
      {cart.length > 0 && tab === "stock" && (
        <div className="floating-cart-bar">
          <div className="floating-cart-info">
            <span className="floating-cart-badge">🛒 {cartTotalQty} 件</span>
            <span className="floating-cart-total">合计 {formatMoney(cartTotalAmount)}</span>
          </div>
          <button type="button" onClick={openCartDrawer} className="floating-cart-btn">
            去结账出小票 →
          </button>
        </div>
      )}

      {/* 底部悬浮胶囊导航栏（手机端） */}
      <nav className="bottom-nav-wrap" aria-label="主导航">
        <div className="bottom-nav">
          {navItems.map((n) => (
            <button
              key={n.key}
              type="button"
              onClick={() => setTab(n.key)}
              className={`nav-item ${tab === n.key ? "is-active" : ""}`}
            >
              <span className="nav-item-icon">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {/* 购物车批量结账抽屉（支持自选日期） */}
      {cartModalOpen && (
        <div
          className="modal-overlay"
          onClick={() => setCartModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="购物车批量结账"
        >
          <form
            onSubmit={handleCheckoutCart}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="section-heading">🛒 批量出货结账袋</h3>
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setCartModalOpen(false);
                }}
                className="log-mini-btn log-mini-btn--danger"
              >
                清空袋子
              </button>
            </div>

            <div className="cart-items-list">
              {cart.map((c) => {
                const thumbUrl =
                  c.image || products.find((p) => p.id === c.productId)?.imageUrl || null;
                return (
                  <div key={c.productId} className="cart-row">
                    <div className="cart-row-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={c.name}
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 8,
                              objectFit: "cover",
                              flexShrink: 0,
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 8,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              background: "rgba(255, 255, 255, 0.7)",
                              fontSize: 16,
                              flexShrink: 0,
                            }}
                          >
                            {getCategoryEmoji(c.category)}
                          </span>
                        )}
                        <span style={{ fontWeight: 800, fontSize: 14 }}>{c.name}</span>
                      </div>
                      <span style={{ fontWeight: 900, color: "var(--macaron-peach-deep)" }}>
                        {formatMoney(c.qty * Number(c.unitPrice || 0))}
                      </span>
                    </div>

                    <div className="cart-row-controls">
                      <div className="mini-stepper">
                        <button
                          type="button"
                          onClick={() => updateCartItemQty(c.productId, -1)}
                          className="mini-step-btn"
                        >
                          −
                        </button>
                        <strong style={{ minWidth: 22, textAlign: "center" }}>{c.qty}</strong>
                        <button
                          type="button"
                          onClick={() => updateCartItemQty(c.productId, 1)}
                          className="mini-step-btn"
                        >
                          +
                        </button>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12 }}>
                        <span style={{ color: "var(--ink-secondary)" }}>单价</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={c.unitPrice}
                          onChange={(e) => updateCartItemPrice(c.productId, e.target.value)}
                          className="mini-price-input"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="cart-date">
                📅 结账日期（默认今天，可选择补录日期）
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="cart-date"
                  type="date"
                  value={cartDate}
                  onChange={(e) => setCartDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
                <button
                  type="button"
                  onClick={() => setCartDate(todayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => setCartDate(yesterdayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  昨天
                </button>
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="cart-buyer">
                顾客名称 / 桌号 / 备注（印在小票上，选填）
              </label>
              <input
                id="cart-buyer"
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="例如：熟客阿明 / 宿舍 302"
                className="cute-input cute-input--box"
              />
            </div>

            <div className="receipt-total-box" style={{ marginTop: 0 }}>
              <span className="receipt-total-label">共 {cartTotalQty} 件商品 · 应收合计</span>
              <span className="receipt-total-val">{formatMoney(cartTotalAmount)}</span>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setCartModalOpen(false)}
                className="btn-soft-cancel"
              >
                继续挑货
              </button>
              <button
                type="submit"
                disabled={submitting || cart.length === 0}
                className="btn-confirm-out"
              >
                {submitting ? "生成小票中..." : "🧾 确认出货并出小票"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 奶油马卡龙电子购物小票弹窗 */}
      {activeReceipt && (
        <div
          className="modal-overlay"
          onClick={() => setActiveReceipt(null)}
          role="dialog"
          aria-modal="true"
          aria-label="电子购物小票"
        >
          <div onClick={(e) => e.stopPropagation()} className="modal-sheet">
            <div className="sheet-handle" aria-hidden="true" />

            <div className="receipt-paper">
              <div className="receipt-brand">
                <div style={{ fontSize: 28 }}>🧁</div>
                <h3 className="receipt-shop-name">仓库小店 · 购物小票</h3>
                <div className="empty-desc">OFFICIAL PASTEL RECEIPT</div>
              </div>

              <div className="receipt-meta">
                <div className="receipt-meta-row">
                  <span>小票单号</span>
                  <strong>{activeReceipt.receiptNo}</strong>
                </div>
                <div className="receipt-meta-row">
                  <span>交易日期</span>
                  <span>
                    {activeReceipt.dateKey} {activeReceipt.timeStr}
                  </span>
                </div>
                <div className="receipt-meta-row">
                  <span>顾客信息</span>
                  <span>{activeReceipt.buyer}</span>
                </div>
              </div>

              <div className="receipt-table">
                {activeReceipt.items.map((it, index) => (
                  <div key={index} className="receipt-line">
                    <div className="receipt-line-left">
                      <span className="receipt-line-name">
                        {getCategoryEmoji(it.category)} {it.name}
                      </span>
                      <span className="receipt-line-sub">
                        {it.qty} 件 × {formatMoney(it.unitPrice)}
                      </span>
                    </div>
                    <span className="receipt-line-amt">{formatMoney(it.subtotal)}</span>
                  </div>
                ))}
              </div>

              <div className="receipt-total-box">
                <span className="receipt-total-label">
                  合计（共 {activeReceipt.totalQty} 件）
                </span>
                <span className="receipt-total-val">{formatMoney(activeReceipt.totalAmount)}</span>
              </div>

              <div className="receipt-footer-note">
                库存与对应日期账单已同步更新 · 谢谢惠顾 ✨
              </div>
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="btn-soft-cancel"
              >
                关闭
              </button>
              <button
                type="button"
                onClick={handleCopyReceiptText}
                className="primary-cute-btn"
                style={{ flex: 1.6 }}
              >
                📋 复制小票发给顾客
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 单品进货 / 出货分开计价面板（支持自选记账日期） */}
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

            <div className="sheet-product-banner">
              <div className="sheet-product-title">
                <span>
                  {getCategoryEmoji(activeAction.product.category)} {activeAction.product.name}
                </span>
                <span className="stock-chip">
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

            <div className="field-group">
              <label className="field-label" htmlFor="move-date">
                📅 记账日期（默认今天，可选择补录其他日期）
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input
                  id="move-date"
                  type="date"
                  value={actionDate}
                  onChange={(e) => setActionDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
                <button
                  type="button"
                  onClick={() => setActionDate(todayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => setActionDate(yesterdayKey)}
                  className="quick-chip"
                  style={{ whiteSpace: "nowrap" }}
                >
                  昨天
                </button>
              </div>
            </div>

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
                  style={{ textAlign: "center", fontWeight: 900, fontSize: 16 }}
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
                className={activeAction.type === "in" ? "btn-confirm-in" : "btn-confirm-out"}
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

      {/* 修改 / 撤销误记流水弹窗（支持修改日期并跨天重算账单） */}
      {editingLog && (
        <div
          className="modal-overlay"
          onClick={() => setEditingLog(null)}
          role="dialog"
          aria-modal="true"
          aria-label="修改进出货流水"
        >
          <form
            onSubmit={handleSaveEditLog}
            onClick={(e) => e.stopPropagation()}
            className="modal-sheet"
          >
            <div className="sheet-handle" aria-hidden="true" />
            <h3 className="section-heading">✎ 修改或撤销误记流水</h3>

            <div className="sheet-product-banner">
              <div className="sheet-product-title">
                <span>
                  {getCategoryEmoji(editingLog.category)} {editingLog.productName}
                </span>
                <span className="stock-chip">原日期 {editingLog.dateKey || "-"}</span>
              </div>
              <div className="empty-desc" style={{ marginTop: 4 }}>
                原记录：{editingLog.type === "in" ? "进货 +" : "出货 -"}
                {editingLog.quantity} 件
                {editingLog.amount != null ? `（金额 ${formatMoney(editingLog.amount)}）` : ""}
                ，改日期或改数量后会自动重算库存与对应每日账单。
              </div>
            </div>

            <div className="mode-switch">
              <button
                type="button"
                onClick={() => setEditLogType("in")}
                className={`mode-switch-btn ${editLogType === "in" ? "is-in" : ""}`}
              >
                📥 进货入库
              </button>
              <button
                type="button"
                onClick={() => setEditLogType("out")}
                className={`mode-switch-btn ${editLogType === "out" ? "is-out" : ""}`}
              >
                📤 出货售出
              </button>
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-date">
                  📅 正确日期 *
                </label>
                <input
                  id="edit-log-date"
                  type="date"
                  value={editLogDate}
                  onChange={(e) => setEditLogDate(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-qty">
                  正确数量 *
                </label>
                <input
                  id="edit-log-qty"
                  type="number"
                  min="1"
                  value={editLogQty}
                  onChange={(e) => updateEditLogQty(e.target.value)}
                  className="cute-input cute-input--box"
                />
              </div>
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-price">
                  正确单价
                </label>
                <input
                  id="edit-log-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={editLogUnitPrice}
                  onChange={(e) => handleEditLogPriceChange(e.target.value)}
                  placeholder="选填"
                  className="cute-input cute-input--box"
                />
              </div>
              <div className="field-group">
                <label className="field-label" htmlFor="edit-log-amt">
                  正确总金额
                </label>
                <input
                  id="edit-log-amt"
                  type="number"
                  step="0.01"
                  min="0"
                  value={editLogAmount}
                  onChange={(e) => setEditLogAmount(e.target.value)}
                  placeholder="自动或手填"
                  className="cute-input cute-input--box"
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label" htmlFor="edit-log-note">
                备注
              </label>
              <input
                id="edit-log-note"
                type="text"
                value={editLogNote}
                onChange={(e) => setEditLogNote(e.target.value)}
                className="cute-input cute-input--box"
              />
            </div>

            <div className="modal-footer-btns">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="btn-soft-cancel"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="primary-cute-btn"
                style={{ flex: 1.5 }}
              >
                {submitting ? "冲正重算中..." : "保存并重算库存/账单"}
              </button>
            </div>

            <div className="danger-zone">
              <span className="empty-desc">整笔完全记错了？可直接撤销删除并退回库存</span>
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  if (!confirmDeleteLog) {
                    setConfirmDeleteLog(true);
                  } else {
                    handleRevertAndDeleteLog(editingLog);
                  }
                }}
                className="btn-soft-danger"
              >
                {confirmDeleteLog ? "再次点击确认撤销" : "🗑 撤销此笔记录"}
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
              <span className="field-label">货品照片（选填）</span>
              <PhotoPicker
                value={editImage}
                emoji={getCategoryEmoji(editCategory)}
                onChange={setEditImage}
              />
            </div>

            <div className="field-group">
              <span className="field-label">分类货架</span>
              <div className="category-pills">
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
              <button
                type="submit"
                disabled={submitting}
                className="primary-cute-btn"
                style={{ flex: 1.5 }}
              >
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

export default function App() {
  const [authSession, setAuthSession] = useState(() => getStoredSession());

  const handleLogout = () => {
    clearStoredSession();
    setAuthSession(null);
  };

  if (!authSession) {
    return <AuthScreen onLoginSuccess={setAuthSession} />;
  }

  return <InventoryApp currentUser={authSession} onLogout={handleLogout} />;
}