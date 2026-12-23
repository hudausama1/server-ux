/** License LGPL-3.0 or later (https://www.gnu.org/licenses/lgpl). */
import { onWillStart } from "@odoo/owl";
import { DomainSelectorDialog } from "@web/core/domain_selector_dialog/domain_selector_dialog";
import { deserializeDate, serializeDateTime } from "@web/core/l10n/dates";
import { _t } from "@web/core/l10n/translation";
import { TreeEditor } from "@web/core/tree_editor/tree_editor";
import { Select } from "@web/core/tree_editor/tree_editor_components";
import { patch } from "@web/core/utils/patch";
import { useEnv, useSubEnv } from "@web/owl2/utils";

// Odoo 20 uses the domain editor for the Custom Filter dialog.
patch(DomainSelectorDialog.prototype, {
  setup() {
    super.setup(...arguments);
    if (this.props.title !== _t("Custom Filter")) {
      return;
    }
    const dateRangeTypes = new Map();
    useSubEnv({ dateRangeTypes });
    onWillStart(async () => {
      const ranges = await this.orm.searchRead(
        "date.range",
        [],
        ["name", "type_id", "date_start", "date_end"]
      );
      for (const range of ranges) {
        const [id, name] = range.type_id;
        const key = "date_range_" + id;
        if (!dateRangeTypes.has(key)) {
          dateRangeTypes.set(key, { name, ranges: [] });
        }
        dateRangeTypes.get(key).ranges.push(range);
      }
    });
  },
});

function rangeValue(type, range) {
  if (type === "date") {
    return [type, "dateRange", range.date_start, range.date_end];
  }
  return [
    type,
    "dateRange",
    serializeDateTime(deserializeDate(range.date_start).startOf("day")),
    serializeDateTime(deserializeDate(range.date_end).endOf("day")),
  ];
}

patch(TreeEditor.prototype, {
  setup() {
    super.setup(...arguments);
    this.dateRangeTypes = useEnv().dateRangeTypes;
  },

  getOperatorEditorInfo(node) {
    const info = super.getOperatorEditorInfo(...arguments);
    const type = this.getFieldDef(node.path)?.type;
    if (!this.dateRangeTypes?.size || !["date", "datetime"].includes(type)) {
      return info;
    }
    return {
      ...info,
      extractProps: (args) => {
        const props = info.extractProps(args);
        for (const [key, group] of this.dateRangeTypes) {
          props.options.push([key, _t("in") + " " + group.name]);
        }
        return {
          ...props,
          value: node.rangeType || props.value,
          update: (key) => {
            const group = this.dateRangeTypes.get(key);
            if (!group) {
              delete node.rangeType;
              return props.update(key);
            }
            return this.updateNode(node, () => {
              node.rangeType = key;
              node.operator = "in range";
              node.negate = false;
              node.value = rangeValue(type, group.ranges[0]);
            });
          },
        };
      },
    };
  },

  async _updatePath(node, path) {
    delete node.rangeType;
    return super._updatePath(node, path);
  },

  getValueEditorInfo(node) {
    const info = super.getValueEditorInfo(...arguments);
    const group = this.dateRangeTypes?.get(node.rangeType);
    if (!group) {
      return info;
    }
    return {
      ...info,
      component: Select,
      extractProps: ({ value, update }) => {
        const type = value[0];
        const selected = group.ranges.find(
          (r) => rangeValue(type, r)[2] === value[2] && rangeValue(type, r)[3] === value[3]
        );
        return {
          value: selected?.id,
          options: group.ranges.map((r) => [r.id, r.name]),
          update: (id) =>
            update(
              rangeValue(
                type,
                group.ranges.find((r) => r.id === id)
              )
            ),
        };
      },
    };
  },
});
