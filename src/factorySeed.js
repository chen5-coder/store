import { collection, doc, getDocs, writeBatch, serverTimestamp } from "firebase/firestore";
import { db } from "./firebase";

export const FACTORY_COLLECTION = "factory_catalog";

export const INITIAL_FACTORY_ITEMS = [
  // Snacks (3 items)
  {
    id: "fac_choc_cadbury",
    name: "Cadbury Dairy Milk Chocolate 160g",
    category: "Snacks",
    stock: 500,
    wholesalePrice: 7.5,
    suggestedSellPrice: 10.9,
    emoji: "🍫",
  },
  {
    id: "fac_oreo_pack",
    name: "Oreo Original Sandwich Cookies 133g",
    category: "Snacks",
    stock: 600,
    wholesalePrice: 3.2,
    suggestedSellPrice: 4.8,
    emoji: "🍪",
  },
  {
    id: "fac_kitkat_share",
    name: "KitKat 2-Finger Sharebag (12 pcs)",
    category: "Snacks",
    stock: 450,
    wholesalePrice: 11.0,
    suggestedSellPrice: 15.5,
    emoji: "🍬",
  },

  // Drinks (3 items)
  {
    id: "fac_milo_1kg",
    name: "Nestle Milo Activ-Go Softpack 1kg",
    category: "Drinks",
    stock: 500,
    wholesalePrice: 16.5,
    suggestedSellPrice: 21.9,
    emoji: "🧋",
  },
  {
    id: "fac_100plus_can",
    name: "100PLUS Isotonic Drink 325ml",
    category: "Drinks",
    stock: 800,
    wholesalePrice: 1.6,
    suggestedSellPrice: 2.5,
    emoji: "🥤",
  },
  {
    id: "fac_nescafe_latte",
    name: "Nescafe Original Can 240ml",
    category: "Drinks",
    stock: 650,
    wholesalePrice: 2.1,
    suggestedSellPrice: 3.2,
    emoji: "☕",
  },

  // Supplies (2 items)
  {
    id: "fac_tissue_box",
    name: "Vinda Deluxe Facial Tissue (4 Boxes)",
    category: "Supplies",
    stock: 400,
    wholesalePrice: 9.8,
    suggestedSellPrice: 13.9,
    emoji: "🧻",
  },
  {
    id: "fac_handwash_500",
    name: "Dettol Antibacterial Hand Wash 500ml",
    category: "Supplies",
    stock: 350,
    wholesalePrice: 8.4,
    suggestedSellPrice: 12.0,
    emoji: "🧴",
  },

  // Others (2 items)
  {
    id: "fac_aa_battery",
    name: "Energizer Max AA Batteries (4s)",
    category: "Others",
    stock: 500,
    wholesalePrice: 6.5,
    suggestedSellPrice: 9.5,
    emoji: "🔋",
  },
  {
    id: "fac_notebook_a5",
    name: "A5 Grid Hardcover Notebook",
    category: "Others",
    stock: 420,
    wholesalePrice: 4.0,
    suggestedSellPrice: 6.9,
    emoji: "📓",
  },
];

let seedPromise = null;

export async function ensureFactoryCatalogSeeded() {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      const colRef = collection(db, FACTORY_COLLECTION);
      const snap = await getDocs(colRef);
      if (!snap.empty) return;

      const batch = writeBatch(db);
      INITIAL_FACTORY_ITEMS.forEach((item) => {
        batch.set(doc(colRef, item.id), {
          ...item,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    } catch (err) {
      console.error("Failed to seed factory catalog:", err);
    } finally {
      seedPromise = null;
    }
  })();
  return seedPromise;
}