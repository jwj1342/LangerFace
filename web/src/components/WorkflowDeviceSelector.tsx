import { useEffect, useId, useState } from "react";
import { getWorkflowLayoutPreference, setWorkflowLayoutPreference, subscribeWorkflowViewport, workflowLayoutMode } from "../services/workflowViewport";
import { Label } from "./ui/label";
import { Select } from "./ui/select";

export function WorkflowDeviceSelector() {
  const id = useId();
  const read = () => ({ preference: getWorkflowLayoutPreference(), mode: workflowLayoutMode() });
  const [state, setState] = useState(read);
  useEffect(() => subscribeWorkflowViewport(() => setState(read())), []);
  const automaticLabel = { desktop: "电脑", tablet: "平板", mobile: "手机" }[state.mode];
  return (
    <div className="workflow-device-selector">
      <Label htmlFor={id}>设备界面</Label>
      <Select id={id} value={state.preference} onChange={event => {
        const value = event.currentTarget.value;
        if (value === "auto" || value === "desktop" || value === "tablet") setWorkflowLayoutPreference(value);
      }}>
        <option value="auto">{state.preference === "auto" ? `自动（${automaticLabel}）` : "自动"}</option>
        <option value="desktop">电脑</option>
        <option value="tablet">平板</option>
      </Select>
    </div>
  );
}
