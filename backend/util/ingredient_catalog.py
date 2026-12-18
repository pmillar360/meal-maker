"""English grocery names and offline Spoonacular reference data."""
import csv
from collections import defaultdict
from functools import cache, lru_cache
from pathlib import Path

import inflect


def _rows(filename):
    with Path(__file__).with_name(filename).open(encoding="utf-8-sig", newline="") as stream:
        yield from csv.reader(stream, delimiter=";")


_english = inflect.engine()
_aliases = {}
for canonical, variants in list(_rows("ingredient_aliases.csv"))[1:]:
    _aliases[canonical] = canonical
    for variant in filter(None, variants.split(",")):
        _aliases[variant] = canonical


@lru_cache(maxsize=4096)
def ingredient_key(name):
    key = " ".join(name.casefold().split())
    prefix, space, noun = key.rpartition(" ")
    if key in _aliases:
        return _aliases[key]
    if not noun or noun in _aliases or noun.endswith(("ss", "us", "is")):
        return key
    singular = _english.singular_noun(noun)
    if singular and singular != noun and _english.plural_noun(singular) == noun:
        key = prefix + space + singular
    return _aliases.get(key, key)


@lru_cache(maxsize=4096)
def ingredient_aliases(key):
    names = {key, *(name for name, target in _aliases.items() if target == key)}
    for name in tuple(names):
        if name.rpartition(" ")[2] in _aliases and name == key:
            continue
        plural = _english.plural_noun(name)
        if plural and ingredient_key(plural) == key:
            names.add(plural)
    return sorted(names)


@cache
def _catalog():
    names = defaultdict(set)
    units = defaultdict(set)
    for name, external_id, possible in _rows("ingredients-with-possible-units.csv"):
        key = ingredient_key(name)
        names[external_id].add(key)
        units[key].update(possible.casefold().split(","))
    return names, units


def spoonacular_names(external_id):
    names, _ = _catalog()
    return names.get(external_id, set())


def accepts_unit(name, unit):
    # Spoonacular also lists varieties and sizes (e.g. "cherry" for tomato).
    _, units = _catalog()
    key = ingredient_key(name)
    if key not in units or ingredient_key(f"{unit} {name}") in units:
        return False
    singular = _english.singular_noun(unit) or unit
    return singular in units[key] and singular in {
        "bag", "box", "bunch", "can", "clove", "dash", "dozen", "handful", "head",
        "jar", "package", "piece", "pinch", "slice", "sprig", "stalk", "tin",
    }
