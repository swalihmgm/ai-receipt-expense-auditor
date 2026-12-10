import {
  AlertCircle,
  ImagePlus,
  Loader2,
  MessageSquareText,
  PenLine,
  ScanLine,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';
import ManualExpenseForm from '../components/ManualExpenseForm';
import ReceiptStagingForm from '../components/ReceiptStagingForm';
import { extractApiError } from '../utils/formatters';

const SAMPLE_UPI_SMS =
  'INR 485.00 debited from A/c XX4821 on 01-12-2026 to VPA swiggy@axisbank (Swiggy Food Delivery). UPI Ref: 634892104512.';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export default function UploadReceipt() {
  const navigate = useNavigate();
  const fileInputRef = useRef(null);

  const [mode, setMode] = useState('photo'); // 'photo' | 'sms' | 'manual'
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [dragging, setDragging] = useState(false);

  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState('');
  const [stagedResult, setStagedResult] = useState(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelectFile = (file) => {
    setError('');
    if (!file) return;

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setError('Please upload a JPEG, PNG, or WEBP image.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Receipt image must be smaller than 5 MB.');
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const clearSelectedFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleExtract = async (e) => {
    e.preventDefault();
    setError('');

    if (mode === 'photo' && !selectedFile) {
      setError('Please choose or drop a receipt photo before extracting.');
      return;
    }
    if (mode === 'sms' && !rawText.trim()) {
      setError('Please paste a bank or UPI transaction alert first.');
      return;
    }

    setExtracting(true);
    try {
      let response;
      if (mode === 'photo') {
        const formData = new FormData();
        formData.append('image', selectedFile);
        response = await api.post('receipts/extract/', formData);
      } else {
        response = await api.post('receipts/extract/', {
          raw_text: rawText.trim(),
        });
      }

      setStagedResult({
        receiptId: response.data.receipt_id,
        imageUrl: previewUrl || response.data.image_url || null,
        rawText: mode === 'sms' ? rawText.trim() : null,
        extractedData: response.data.extracted_data,
      });
    } catch (err) {
      setError(
        extractApiError(
          err,
          'We could not extract fields from that input. Try a clearer image or edit the SMS text.',
        ),
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleReset = () => {
    setStagedResult(null);
    setError('');
    clearSelectedFile();
    setRawText('');
  };

  const navigateSaved = (savedExpense) => {
    navigate('/', {
      state: {
        month: savedExpense?.date ? savedExpense.date.slice(0, 7) : undefined,
        savedMessage: savedExpense?.merchant
          ? `Saved "${savedExpense.merchant}" to your ledger.`
          : 'Expense saved to your ledger.',
      },
    });
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Add or Scan Expense</h1>
          <p className="page-subtitle">
            {stagedResult
              ? 'Side-by-side verification before committing to your financial ledger.'
              : 'Upload a receipt photo, paste a bank UPI alert, or enter an expense manually.'}
          </p>
        </div>
      </div>

      {stagedResult ? (
        <ReceiptStagingForm
          receiptId={stagedResult.receiptId}
          imageUrl={stagedResult.imageUrl}
          rawText={stagedResult.rawText}
          extractedData={stagedResult.extractedData}
          onSaved={navigateSaved}
          onReset={handleReset}
        />
      ) : (
        <div className="card card-padded" style={{ maxWidth: 740 }}>
          <div style={{ marginBottom: 20 }}>
            <div className="segmented-tabs segmented-tabs-3" role="tablist" aria-label="Expense input method">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'photo'}
                className={`segmented-tab${mode === 'photo' ? ' active' : ''}`}
                onClick={() => {
                  setMode('photo');
                  setError('');
                }}
              >
                <ImagePlus size={16} />
                <span>Upload Receipt Photo</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'sms'}
                className={`segmented-tab${mode === 'sms' ? ' active' : ''}`}
                onClick={() => {
                  setMode('sms');
                  setError('');
                }}
              >
                <MessageSquareText size={16} />
                <span>Paste Bank / UPI Alert</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'manual'}
                className={`segmented-tab${mode === 'manual' ? ' active' : ''}`}
                onClick={() => {
                  setMode('manual');
                  setError('');
                }}
              >
                <PenLine size={16} />
                <span>Manual Entry</span>
              </button>
            </div>
          </div>

          {mode === 'manual' ? (
            <ManualExpenseForm
              onSaved={navigateSaved}
              submitLabel="Save to Ledger"
            />
          ) : (
            <>
              {error && (
                <div className="alert alert-error" role="alert" style={{ marginBottom: 16 }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleExtract}>
                {mode === 'photo' ? (
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      style={{ display: 'none' }}
                      onChange={(e) => handleSelectFile(e.target.files?.[0])}
                    />

                    {!previewUrl ? (
                      <div
                        className={`dropzone${dragging ? ' dragging' : ''}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => fileInputRef.current?.click()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            fileInputRef.current?.click();
                          }
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragging(false);
                          handleSelectFile(e.dataTransfer.files?.[0]);
                        }}
                      >
                        <div
                          style={{
                            width: 46,
                            height: 46,
                            borderRadius: 10,
                            backgroundColor: '#EEF2FF',
                            color: '#4F46E5',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            marginBottom: 12,
                          }}
                        >
                          <Upload size={22} />
                        </div>
                        <div style={{ fontWeight: 600, fontSize: '15px', color: '#0F172A' }}>
                          Drop a receipt photo here, or click to browse
                        </div>
                        <div style={{ fontSize: '13px', color: '#64748B', marginTop: 4 }}>
                          Supports JPEG, PNG, and WEBP up to 5 MB
                        </div>
                      </div>
                    ) : (
                      <div className="preview-stage" style={{ maxHeight: 420 }}>
                        <img
                          src={previewUrl}
                          alt="Selected receipt"
                          style={{
                            display: 'block',
                            width: '100%',
                            maxHeight: 420,
                            objectFit: 'contain',
                          }}
                        />

                        {!extracting && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={clearSelectedFile}
                            style={{ position: 'absolute', top: 12, right: 12 }}
                          >
                            <X size={14} />
                            <span>Remove</span>
                          </button>
                        )}

                        {extracting && (
                          <div className="scan-overlay" aria-live="polite">
                            <div className="scan-beam" />
                            <Loader2 size={28} className="spin" />
                            <div style={{ fontWeight: 600, fontSize: '15px' }}>
                              Extracting merchant, line items, and tax...
                            </div>
                            <div style={{ fontSize: '12.5px', opacity: 0.88 }}>
                              Validating structured fields with VeriLedger AI
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <label className="field-label" htmlFor="sms-alert-input">
                        Bank Debit SMS or UPI Confirmation Text
                      </label>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={extracting}
                        onClick={() => {
                          setRawText(SAMPLE_UPI_SMS);
                          setError('');
                        }}
                      >
                        <Sparkles size={13} color="#4F46E5" />
                        <span>Try Sample UPI SMS</span>
                      </button>
                    </div>

                    <div className="preview-stage" style={{ backgroundColor: '#FFFFFF' }}>
                      <textarea
                        id="sms-alert-input"
                        rows={5}
                        className="textarea mono-num"
                        style={{ border: 'none', resize: 'vertical' }}
                        placeholder="Paste your bank debit alert or UPI receipt message..."
                        value={rawText}
                        disabled={extracting}
                        onChange={(e) => setRawText(e.target.value)}
                      />

                      {extracting && (
                        <div className="scan-overlay" aria-live="polite">
                          <div className="scan-beam" />
                          <Loader2 size={24} className="spin" />
                          <div style={{ fontWeight: 600, fontSize: '14px' }}>
                            Extracting merchant, line items, and tax...
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div
                  style={{
                    marginTop: 18,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <span style={{ fontSize: '12.5px', color: '#64748B' }}>
                    Nothing is added to your ledger until you review and approve.
                  </span>
                  <button type="submit" className="btn btn-primary" disabled={extracting}>
                    {extracting ? <Loader2 size={16} className="spin" /> : <ScanLine size={16} />}
                    <span>{extracting ? 'Analyzing receipt...' : 'Extract Receipt Details'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
