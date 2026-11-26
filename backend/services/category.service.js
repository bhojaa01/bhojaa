const { Category, Food } = require("../models");
const { langOf, named } = require("../utils/lang");

function list(who) {
  const lang = langOf(who);
  const foods = Food.all();
  return {
    categories: Category.all().map((c) => ({
      id: c._id,
      name: named(c, lang),
      en: c.name,
      slug: c.slug,
      image: c.image || "",
      diet: c.diet || "all",
      foods: foods
        .filter((f) => String(f.categoryId) === String(c._id))
        .map((f) => ({ id: f._id, name: named(f, lang), en: f.name }))
    }))
  };
}

module.exports = { list };
