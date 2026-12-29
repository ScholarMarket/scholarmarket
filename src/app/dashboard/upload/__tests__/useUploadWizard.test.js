import { renderHook, act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useUploadWizard } from "@/app/dashboard/upload/hooks/useUploadWizard";

describe("useUploadWizard (#321)", () => {
  it("validates step 1 file presence and advances steps cleanly", () => {
    const { result } = renderHook(() => useUploadWizard());

    expect(result.current.currentStep).toBe(1);

    // Cannot advance without a document file
    act(() => {
      result.current.handleNext();
    });
    expect(result.current.currentStep).toBe(1);
    expect(result.current.error).toBe("Please upload a document file.");

    // Provide valid PDF file and advance to step 2
    act(() => {
      result.current.handleDocChange({
        target: { files: [new File(["hello"], "notes.pdf", { type: "application/pdf" })] },
      });
    });
    act(() => {
      result.current.handleNext();
    });
    expect(result.current.currentStep).toBe(2);
    expect(result.current.error).toBeNull();

    // Cannot advance from step 2 without title
    act(() => {
      result.current.handleNext();
    });
    expect(result.current.currentStep).toBe(2);
    expect(result.current.error).toBe("Please enter a document title.");

    act(() => {
      result.current.setTitle("Linear Algebra Notes");
    });
    act(() => {
      result.current.handleNext();
    });
    expect(result.current.currentStep).toBe(3);

    act(() => {
      result.current.handlePrevious();
    });
    expect(result.current.currentStep).toBe(2);
  });
});
