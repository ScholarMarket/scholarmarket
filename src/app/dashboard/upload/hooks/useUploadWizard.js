"use client";

import { useState } from "react";
import { validateWizardStep } from "../services/uploadWizardValidation";

export function useUploadWizard({ totalSteps = 4 } = {}) {
  const [currentStep, setCurrentStep] = useState(1);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [subject, setSubject] = useState("");
  const [price, setPrice] = useState("");
  const [usageRights, setUsageRights] = useState("Standard License (download only)");
  const [visibility, setVisibility] = useState("public");
  const [docFile, setDocFile] = useState(null);
  const [docFileName, setDocFileName] = useState(null);
  const [thumbFile, setThumbFile] = useState(null);
  const [thumbPreview, setThumbPreview] = useState(null);
  const [error, setError] = useState(null);
  const [errorType, setErrorType] = useState(null);

  const handleDocChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setDocFile(file);
      setDocFileName(file.name);
    }
  };

  const handleThumbChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setThumbFile(file);
      setThumbPreview(URL.createObjectURL(file));
    }
  };

  const validateStep = (step) => {
    const message = validateWizardStep(step, { docFile, thumbFile, title });
    if (message) {
      setError(message);
      return false;
    }
    return true;
  };

  const handleNext = () => {
    setError(null);
    setErrorType(null);
    if (validateStep(currentStep) && currentStep < totalSteps) {
      setCurrentStep((prev) => prev + 1);
    }
  };

  const handlePrevious = () => {
    setError(null);
    if (currentStep > 1) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  return {
    currentStep,
    setCurrentStep,
    title,
    setTitle,
    description,
    setDescription,
    category,
    setCategory,
    subject,
    setSubject,
    price,
    setPrice,
    usageRights,
    setUsageRights,
    visibility,
    setVisibility,
    docFile,
    setDocFile,
    docFileName,
    thumbFile,
    thumbPreview,
    error,
    setError,
    errorType,
    setErrorType,
    handleDocChange,
    handleThumbChange,
    validateStep,
    handleNext,
    handlePrevious,
  };
}
