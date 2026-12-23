"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

const CATEGORIES = [
  { key: "ALL", label: "ALL" },
  { key: "CURRENT EVENTS", label: "CURRENT EVENTS" },
  { key: "POLITICS", label: "POLITICS" },
  { key: "SPORTS", label: "SPORTS" },
  { key: "CULTURE", label: "CULTURE" },
  { key: "TECH", label: "TECH" },
  { key: "CALLOUTS", label: "CALLOUTS" },
];

type HotTopic = { slug: string; name: string; people: number; rising: boolean };

const SORTS = [
  { key: "hot", label: "HOT POT" },
  { key: "active", label: "MOST ACTIVE" },
  { key: "ending", label: "ENDING SOON" },
  { key: "new", label: "NEW CHALLENGES" },
];

export function BrowseBar() {
  const router = useRouter();
  const params = useSearchParams();
  const catParam = params.get("cat") || "ALL";
  const sort = params.get("sort") || "hot";
  // What people on Beef are actually talking about (lib/topics.ts), not a fixed list.
  const [hotTopics, setHotTopics] = useState<HotTopic[]>([]);
  useEffect(() => {
    fetch("/api/topics/hot")
      .then((res) => (res.ok ? res.json() : { topics: [] }))
      .then((data) => setHotTopics(data.topics ?? []))
      .catch(() => setHotTopics([]));
  }, []);

  // Parse selected categories (comma-separated)
  const selectedCategories = catParam === "ALL" ? ["ALL"] : catParam.split(",").filter(Boolean);

  const toggleCategory = (cat: string) => {
    const p = new URLSearchParams(params.toString());

    // If clicking "ALL", clear everything and set to ALL
    if (cat === "ALL") {
      p.set("cat", "ALL");
      router.push(`/?${p.toString()}`);
      return;
    }

    // If currently on ALL, start fresh with this category
    if (selectedCategories.includes("ALL")) {
      p.set("cat", cat);
      router.push(`/?${p.toString()}`);
      return;
    }

    // Toggle the category
    let newCategories = [...selectedCategories];
    if (newCategories.includes(cat)) {
      // Deselect
      newCategories = newCategories.filter(c => c !== cat);
      // If nothing left, go back to ALL
      if (newCategories.length === 0) {
        newCategories = ["ALL"];
      }
    } else {
      // Add to selection
      newCategories.push(cat);
    }

    p.set("cat", newCategories.join(","));
    router.push(`/?${p.toString()}`);
  };

  const updateSort = (value: string) => {
    const p = new URLSearchParams(params.toString());
    p.set("sort", value);
    router.push(`/?${p.toString()}`);
  };

  return (
    <div className="border-y border-beef-border py-3">
      <div className="container-beef space-y-3">

        {/* Categories — horizontally scrollable on mobile */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
          <span className="section-label shrink-0">BROWSE</span>
          {CATEGORIES.map((cat) => {
            const isSelected = selectedCategories.includes(cat.key);
            return (
              <button
                key={cat.key}
                onClick={() => toggleCategory(cat.key)}
                className={`text-xs font-bold tracking-widest px-3 py-1.5 rounded-full border transition-all duration-150 shrink-0 ${
                  isSelected
                    ? "border-beef-gold bg-beef-gold/10 text-beef-gold"
                    : "border-beef-border text-beef-text-muted hover:border-beef-gold/50 hover:text-beef-text"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
          <span className="section-label shrink-0 ml-2">SORT</span>
          {SORTS.map((s) => (
            <button
              key={s.key}
              onClick={() => updateSort(s.key)}
              className={`text-xs font-bold tracking-widest px-3 py-1.5 rounded-full border transition-all duration-150 shrink-0 ${
                sort === s.key
                  ? "border-beef-gold bg-beef-gold/10 text-beef-gold"
                  : "border-beef-border text-beef-text-muted hover:border-beef-gold/50 hover:text-beef-text"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Hot topics — horizontally scrollable on mobile */}
        {hotTopics.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
            <span className="section-label shrink-0">🔥 HOT</span>
            {hotTopics.map((topic) => (
              <Link
                key={topic.slug}
                href={`/topic/${topic.slug}`}
                title={`${topic.people} ${topic.people === 1 ? "person" : "people"} talking about this this week`}
                className="text-xs font-bold px-3 py-1 rounded-full border transition-all duration-150 shrink-0 border-beef-border/60 text-beef-text-muted hover:border-beef-orange/50 hover:text-beef-text"
              >
                {topic.rising && <span className="text-beef-orange mr-1">↑</span>}
                {topic.name}
              </Link>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}
