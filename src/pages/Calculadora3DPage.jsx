import React, { useState, useMemo, useEffect, useRef } from 'react'
import { parse3mfFile } from '../utils/parse3mf'
import Viewer3D from '../components/Viewer3D'

export default function Calculadora3DPage({ initialData, externalFile = null, editingJob = null, isEmbeddedInLab = false, dbEnergy = null, dbFilaments = [], dbInventory = [], amsLinks = [], onSaveJobToDb = null, onUpdateJobInDb = null, onCancelEditJob = null, onNavigateToJobs = null }) {
  // ── Modo Embed & Roteamento ──────────────────────────────────────
  const isEmbed = useMemo(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get('embed') === 'true' || window.location.hash.includes('embed')
  }, [])

  // Voltar para a Home ou para o Lab
  const handleGoHome = () => {
    if (window.history.length > 1) {
      window.history.pushState({}, '', '/')
      window.dispatchEvent(new PopStateEvent('popstate'))
    } else {
      window.location.href = '/'
    }
  }

  // ── Presets ──────────────────────────────────────────────────────
  const PRESETS = [
    {
      id: 'planilha_base',
      label: 'Exemplo da Planilha',
      icon: '📊',
      filaments: [
        { id: 1, name: 'Filamento Padrão (PLA)', pricePerKg: 77, weightGrams: 127.11 }
      ],
      hours: 0,
      minutes: 17,
      powerWatts: 400,
      energyRate: 0.95,
      additionalCosts: 2.0,
      hasPainting: false,
      paintUnitCost: 6.0,
      paintBottles: 2,
      paintLabor: 10.0,
      profitMargin: 100,
      customSalePrice: 35.0,
    },
    {
      id: 'multimaterial',
      label: 'Multi-Cor / Suporte (2 Filamentos)',
      icon: '🎨',
      filaments: [
        { id: 1, name: 'PLA Principal (Corpo)', pricePerKg: 85, weightGrams: 140 },
        { id: 2, name: 'PLA Silk Ouro (Detalhes)', pricePerKg: 135, weightGrams: 35 }
      ],
      hours: 4,
      minutes: 30,
      powerWatts: 350,
      energyRate: 0.95,
      additionalCosts: 3.5,
      hasPainting: false,
      paintUnitCost: 6.0,
      paintBottles: 1,
      paintLabor: 0,
      profitMargin: 120,
      customSalePrice: '',
    },
    {
      id: 'com_pintura',
      label: 'Com Pintura Artística',
      icon: '🖌️',
      filaments: [
        { id: 1, name: 'Filamento Premium (PLA+)', pricePerKg: 129.9, weightGrams: 180 }
      ],
      hours: 5,
      minutes: 0,
      powerWatts: 400,
      energyRate: 1.19,
      additionalCosts: 4.0,
      hasPainting: true,
      paintUnitCost: 6.0,
      paintBottles: 2,
      paintLabor: 15.0,
      profitMargin: 150,
      customSalePrice: '',
    }
  ]

  // ── States dos Parâmetros ────────────────────────────────────────
  const [filaments, setFilaments] = useState([
    { id: 1, name: 'Filamento 1 (Principal)', pricePerKg: 77.0, weightGrams: 127.11 }
  ])
  const [hours, setHours] = useState(0)
  const [minutes, setMinutes] = useState(17)
  const [powerWatts, setPowerWatts] = useState(400)
  const [energyRate, setEnergyRate] = useState(0.95)
  const [additionalCosts, setAdditionalCosts] = useState(2.0)
  
  // Insumos do Estoque Geral (separado entre Tempo de Impressão e Pintura)
  const [hasSupplies, setHasSupplies] = useState(false)
  const [selectedSupplies, setSelectedSupplies] = useState([])

  const handleToggleSupplies = (enabled) => {
    setHasSupplies(enabled)
    if (enabled && selectedSupplies.length === 0 && dbInventory.length > 0) {
      const first = dbInventory[0]
      setSelectedSupplies([
        {
          id: 1,
          inventoryItemId: first.id,
          name: first.name,
          unit: first.unit || 'un',
          unitCost: Number(first.unit_cost) || 0,
          availableQty: Number(first.quantity) || 0,
          quantityUsed: 1
        }
      ])
    }
  }

  const addSupplyRow = () => {
    const nextId = selectedSupplies.length ? Math.max(...selectedSupplies.map((s) => s.id)) + 1 : 1
    const usedIds = new Set(selectedSupplies.map((s) => Number(s.inventoryItemId)))
    const candidate = dbInventory.find((i) => !usedIds.has(Number(i.id))) || dbInventory[0]
    if (!candidate) return
    setSelectedSupplies([
      ...selectedSupplies,
      {
        id: nextId,
        inventoryItemId: candidate.id,
        name: candidate.name,
        unit: candidate.unit || 'un',
        unitCost: Number(candidate.unit_cost) || 0,
        availableQty: Number(candidate.quantity) || 0,
        quantityUsed: 1
      }
    ])
  }

  const removeSupplyRow = (rowId) => {
    setSelectedSupplies(selectedSupplies.filter((s) => s.id !== rowId))
  }

  const selectSupplyItem = (rowId, invIdStr) => {
    const found = dbInventory.find((i) => String(i.id) === String(invIdStr))
    if (!found) return
    setSelectedSupplies((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? {
              ...row,
              inventoryItemId: found.id,
              name: found.name,
              unit: found.unit || 'un',
              unitCost: Number(found.unit_cost) || 0,
              availableQty: Number(found.quantity) || 0
            }
          : row
      )
    )
  }

  const updateSupplyQty = (rowId, value) => {
    setSelectedSupplies((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, quantityUsed: value } : row))
    )
  }

  // Mantém saldo/custo dos insumos sincronizados quando o Estoque Geral muda
  useEffect(() => {
    if (!dbInventory || dbInventory.length === 0) return
    setSelectedSupplies((prev) =>
      prev.map((row) => {
        const latest = dbInventory.find((i) => Number(i.id) === Number(row.inventoryItemId))
        if (!latest) return row
        return {
          ...row,
          name: latest.name,
          unit: latest.unit || 'un',
          unitCost: Number(latest.unit_cost) || 0,
          availableQty: Number(latest.quantity) || 0
        }
      })
    )
  }, [dbInventory])

  // Pintura e Pós-Processamento
  const [hasPainting, setHasPainting] = useState(false)
  const [paintUnitCost, setPaintUnitCost] = useState(6.0)
  const [paintBottles, setPaintBottles] = useState(2)
  const [paintLabor, setPaintLabor] = useState(10.0)

  // Lucro e Precificação
  const [profitMargin, setProfitMargin] = useState(100)
  const [customSalePrice, setCustomSalePrice] = useState('')
  const [copied, setCopied] = useState(false)

  // ── Upload e Leitura de 3MF / G-Code ─────────────────────────────
  const [isDragging, setIsDragging] = useState(false)
  const [parsingLoading, setParsingLoading] = useState(false)
  const [uploadedFileSummary, setUploadedFileSummary] = useState(null)
  const [uploadError, setUploadError] = useState(null)
  const [model3d, setModel3d] = useState(null)
  const [modelDimensions, setModelDimensions] = useState(null)
  const [modelVolumeCm3, setModelVolumeCm3] = useState(0)
  const fileInputRef = useRef(null)

  // Sincroniza dados iniciais caso venham de outros módulos do laboratório (Ex: Chaveiro ou SVG 3MF)
  useEffect(() => {
    if (initialData) {
      if (initialData.weightGrams) {
        setFilaments(prev => [
          { ...prev[0], weightGrams: initialData.weightGrams },
          ...prev.slice(1)
        ])
      }
      if (initialData.hours !== undefined) setHours(initialData.hours)
      if (initialData.minutes !== undefined) setMinutes(initialData.minutes)
    }
  }, [initialData])

  // Integração MakerOps SQLite (kW/h automático + salvar/editar orçamento/impressão)
  const [jobTitle, setJobTitle] = useState('')
  const [jobClient, setJobClient] = useState('')
  const [jobQuantity, setJobQuantity] = useState(1)
  const [jobStatus, setJobStatus] = useState('orcamento')
  const [jobNotes, setJobNotes] = useState('')
  const [editingFileName, setEditingFileName] = useState('')
  const [deductOnSave, setDeductOnSave] = useState(false)
  const [savingJob, setSavingJob] = useState(false)
  const [saveFeedback, setSaveFeedback] = useState('')

  useEffect(() => {
    if (editingJob) return
    if (dbEnergy && dbEnergy.calculated_kwh_price) {
      setEnergyRate(Number(dbEnergy.calculated_kwh_price))
    }
    if (dbEnergy && dbEnergy.default_printer_watts) {
      setPowerWatts(Number(dbEnergy.default_printer_watts))
    }
  }, [dbEnergy, editingJob])

  // Preenche toda a calculadora quando um orçamento existente é aberto para edição
  useEffect(() => {
    if (!editingJob) return
    const qty = Math.max(1, Number(editingJob.quantity) || 1)
    setJobTitle(editingJob.title || '')
    setJobClient(editingJob.client_name || '')
    setJobQuantity(qty)
    setJobStatus(editingJob.status || 'orcamento')
    setJobNotes(editingJob.notes || '')
    setDeductOnSave(false)
    setSaveFeedback('')
    setUploadError(null)
    setModel3d(null)

    const savedFileName = editingJob.file_name || ''
    setEditingFileName(savedFileName)
    if (savedFileName) {
      setUploadedFileSummary({
        fileName: savedFileName,
        slicer: 'Orçamento salvo',
        printerModel: '',
        filamentsCount: (editingJob.filaments || []).length,
        totalGrams: (editingJob.filaments || []).reduce((acc, f) => acc + (Number(f.weight_grams) || 0), 0)
      })
    } else {
      setUploadedFileSummary(null)
    }

    const savedFilaments = Array.isArray(editingJob.filaments) ? editingJob.filaments : []
    if (savedFilaments.length > 0) {
      setFilaments(
        savedFilaments.map((f, idx) => ({
          id: idx + 1,
          dbFilamentId: f.filament_id || null,
          name: f.filament_name || f.name || `Filamento ${idx + 1}`,
          pricePerKg: Number(f.price_per_kg) || 0,
          weightGrams: Number(f.weight_grams) || 0
        }))
      )
    } else {
      setFilaments([{ id: 1, name: 'Filamento 1 (Principal)', pricePerKg: 77.0, weightGrams: 0 }])
    }

    const defaultWatts =
      dbEnergy && Number(dbEnergy.default_printer_watts) > 0 ? Number(dbEnergy.default_printer_watts) : 350
    const defaultRate =
      dbEnergy && Number(dbEnergy.calculated_kwh_price) > 0 ? Number(dbEnergy.calculated_kwh_price) : 0.95
    const resolvedWatts = Number(editingJob.power_watts) > 0 ? Number(editingJob.power_watts) : defaultWatts
    const resolvedRate = Number(editingJob.kwh_rate) > 0 ? Number(editingJob.kwh_rate) : defaultRate

    let resolvedHours = Number(editingJob.print_hours) || 0
    let resolvedMinutes = Number(editingJob.print_minutes) || 0
    if (resolvedHours === 0 && resolvedMinutes === 0 && Number(editingJob.print_time_minutes) > 0) {
      const totalM = Math.round(Number(editingJob.print_time_minutes))
      resolvedHours = Math.floor(totalM / 60)
      resolvedMinutes = totalM % 60
    }
    // Recupera o tempo aproximado em orçamentos antigos do Firebase que não gravaram print_hours/print_minutes
    if (resolvedHours === 0 && resolvedMinutes === 0 && Number(editingJob.energy_cost) > 0 && resolvedWatts > 0 && resolvedRate > 0) {
      const unitEnergy = Number(editingJob.energy_cost) / qty
      const estimatedHoursFloat = unitEnergy / ((resolvedWatts / 1000) * resolvedRate)
      const totalMins = Math.max(1, Math.round(estimatedHoursFloat * 60))
      resolvedHours = Math.floor(totalMins / 60)
      resolvedMinutes = totalMins % 60
    }

    setHours(resolvedHours)
    setMinutes(resolvedMinutes)
    setPowerWatts(resolvedWatts)
    setEnergyRate(resolvedRate)
    setAdditionalCosts(Number(((Number(editingJob.additional_costs) || 0) / qty).toFixed(2)))

    const savedInventory = Array.isArray(editingJob.inventory_items)
      ? editingJob.inventory_items.filter((i) => Number(i.quantity_used) > 0)
      : []
    if (savedInventory.length > 0) {
      setHasSupplies(true)
      setSelectedSupplies(
        savedInventory.map((inv, idx) => {
          const latest = (dbInventory || []).find((i) => String(i.id) === String(inv.inventory_item_id))
          return {
            id: idx + 1,
            inventoryItemId: inv.inventory_item_id || latest?.id || '',
            name: inv.item_name || inv.name || latest?.name || 'Insumo',
            unit: inv.unit || latest?.unit || 'un',
            unitCost: Number(inv.unit_cost ?? latest?.unit_cost) || 0,
            availableQty: latest ? Number(latest.quantity) || 0 : 0,
            quantityUsed: Number(inv.quantity_used) || 1
          }
        })
      )
    } else {
      setHasSupplies(false)
      setSelectedSupplies([])
    }

    const unitPaintingCost = Number(((Number(editingJob.painting_cost) || 0) / qty).toFixed(2))
    if (unitPaintingCost > 0) {
      setHasPainting(true)
      setPaintUnitCost(0)
      setPaintBottles(0)
      setPaintLabor(unitPaintingCost)
    } else {
      setHasPainting(false)
    }

    const marginVal = Number(editingJob.profit_margin) || 100
    setProfitMargin(marginVal)
    const unitTotalCost = (Number(editingJob.total_cost) || 0) / qty
    const unitSalePrice = (Number(editingJob.sale_price) || 0) / qty
    const expectedSuggested = unitTotalCost * (1 + marginVal / 100)
    if (unitSalePrice > 0 && Math.abs(unitSalePrice - expectedSuggested) > 0.05) {
      setCustomSalePrice(Number(unitSalePrice.toFixed(2)))
    } else {
      setCustomSalePrice('')
    }

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [editingJob])

  const selectStockFilament = (rowId, stockIdStr) => {
    if (!stockIdStr) {
      setFilaments(prev => prev.map(item => item.id === rowId ? { ...item, dbFilamentId: null } : item))
      return
    }
    const found = dbFilaments.find(item => String(item.id) === String(stockIdStr))
    if (!found) return
    setFilaments(prev =>
      prev.map(item =>
        item.id === rowId
          ? {
              ...item,
              dbFilamentId: found.id,
              name: `${found.name} (${found.material})`,
              pricePerKg: Number(found.price_per_kg) || 0
            }
          : item
      )
    )
  }

  const handleSaveJobToMakerOps = async () => {
    if (savingJob) return
    if (editingJob && !onUpdateJobInDb) return
    if (!editingJob && !onSaveJobToDb) return
    setSavingJob(true)
    try {
      const qty = Math.max(1, Number(jobQuantity) || 1)
      const fallbackName = uploadedFileSummary?.fileName || editingFileName || 'Peça 3D'
      const payload = {
        title: (jobTitle || fallbackName).trim(),
        client_name: jobClient.trim(),
        status: jobStatus,
        quantity: qty,
        print_hours: Number(hours) || 0,
        print_minutes: Number(minutes) || 0,
        print_time_minutes: (Number(hours) || 0) * 60 + (Number(minutes) || 0),
        power_watts: Number(powerWatts) || 350,
        kwh_rate: Number(energyRate) || 0.95,
        filament_cost: Number((calculations.totalFilamentCost * qty).toFixed(2)),
        energy_cost: Number((calculations.energyCost * qty).toFixed(2)),
        supplies_cost: Number((calculations.totalSuppliesCost * qty).toFixed(2)),
        painting_cost: Number((calculations.totalPaintingCost * qty).toFixed(2)),
        additional_costs: Number((calculations.addCost * qty).toFixed(2)),
        total_cost: Number((calculations.totalCost * qty).toFixed(2)),
        profit_margin: Number(profitMargin) || 100,
        sale_price: Number((calculations.finalPrice * qty).toFixed(2)),
        net_profit: Number((calculations.netProfit * qty).toFixed(2)),
        deduct_filaments: deductOnSave,
        file_name: uploadedFileSummary?.fileName || editingFileName || '',
        notes: jobNotes.trim(),
        filaments: filaments.map(f => ({
          filament_id: f.dbFilamentId || null,
          filament_name: f.name || 'Filamento',
          price_per_kg: Number(f.pricePerKg) || 0,
          weight_grams: Number(f.weightGrams) || 0
        })),
        inventory_items: hasSupplies
          ? calculations.suppliesBreakdown
              .filter(s => s.quantityUsed > 0)
              .map(s => ({
                inventory_item_id: s.inventoryItemId || null,
                item_name: s.name || 'Insumo',
                unit: s.unit || 'un',
                unit_cost: Number(s.unitCost) || 0,
                quantity_used: Number(s.quantityUsed) || 0
              }))
          : []
      }
      if (editingJob && onUpdateJobInDb) {
        await onUpdateJobInDb(editingJob.id, payload)
        setSaveFeedback('Alterações do orçamento salvas com sucesso!')
      } else {
        await onSaveJobToDb(payload)
        setSaveFeedback(deductOnSave ? 'Salvo no MakerOps com baixa automática no estoque!' : 'Orçamento/impressão salvo no MakerOps!')
      }
      setTimeout(() => setSaveFeedback(''), 4500)
    } finally {
      setSavingJob(false)
    }
  }

  // Modal de Código Embed
  const [showEmbedModal, setShowEmbedModal] = useState(false)
  const [copiedEmbed, setCopiedEmbed] = useState(false)

  // Aplicar Preset
  const applyPreset = (preset) => {
    setFilaments(preset.filaments.map(f => ({ ...f })))
    setHours(preset.hours)
    setMinutes(preset.minutes)
    setPowerWatts(preset.powerWatts)
    setEnergyRate(preset.energyRate)
    setAdditionalCosts(preset.additionalCosts)
    setHasPainting(preset.hasPainting)
    setPaintUnitCost(preset.paintUnitCost)
    setPaintBottles(preset.paintBottles)
    setPaintLabor(preset.paintLabor)
    setProfitMargin(preset.profitMargin)
    setCustomSalePrice(preset.customSalePrice !== '' ? preset.customSalePrice : '')
    setUploadedFileSummary(null)
    setUploadError(null)
    setModel3d(null)
  }

  // ── Leitura de Arquivo 3MF / GCODE ──────────────────────────────
  const handleFileProcess = async (file) => {
    if (!file) return
    setParsingLoading(true)
    setUploadError(null)

    try {
      const result = await parse3mfFile(file)
      console.log('3MF Parse Result:', result)
      if (result.success) {
        if (result.filaments && result.filaments.length > 0) {
          const mappedFilaments = result.filaments.map((rf, idx) => {
            const slotIndex = Number.isFinite(Number(rf.id)) && Number(rf.id) > 0 ? Number(rf.id) - 1 : idx
            const amsUnit = Math.floor(slotIndex / 4)
            const amsTray = slotIndex % 4
            const slotKey = `${amsUnit}-${amsTray}`
            const link = (amsLinks || []).find((l) => String(l.slot_key) === slotKey && l.filament_id)
            const stockFil = link
              ? (dbFilaments || []).find((df) => String(df.id) === String(link.filament_id))
              : null
            if (stockFil) {
              return {
                ...rf,
                dbFilamentId: stockFil.id,
                name: `${stockFil.name} (${stockFil.material}) [AMS ${amsUnit + 1} • Slot ${amsTray + 1}]`,
                pricePerKg: Number(stockFil.price_per_kg) || rf.pricePerKg || 85
              }
            }
            return rf
          })
          setFilaments(mappedFilaments)
        }
        if (result.hours !== undefined) setHours(result.hours)
        if (result.minutes !== undefined) setMinutes(result.minutes)

        if (result.model3d) {
          setModel3d(result.model3d)
          setModelDimensions(result.dimensions || null)
          setModelVolumeCm3(result.volumeCm3 || 0)
        } else {
          setModel3d(null)
        }

        setUploadedFileSummary({
          fileName: file.name,
          slicer: result.slicer,
          printerModel: result.printerModel,
          filamentsCount: result.filaments ? result.filaments.length : 1,
          totalGrams: result.filaments ? result.filaments.reduce((acc, f) => acc + (f.weightGrams || 0), 0) : 0,
          hours: result.hours,
          minutes: result.minutes,
          isGeometryEstimated: result.isGeometryEstimated,
          volumeCm3: result.volumeCm3,
          rawSummary: result.rawSummary
        })
      } else {
        setUploadError(result.error || 'Não foi possível extrair dados válidos do arquivo.')
        setModel3d(null)
      }
    } catch (err) {
      setUploadError('Erro ao processar arquivo: ' + (err.message || 'formato incompatível'))
      setModel3d(null)
    } finally {
      setParsingLoading(false)
    }
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileProcess(e.dataTransfer.files[0])
    }
  }

  const handleDragOver = (e) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e) => {
    e.preventDefault()
    setIsDragging(false)
  }

  // ── Manipulação de Filamentos ────────────────────────────────────
  const addFilament = () => {
    const nextId = filaments.length ? Math.max(...filaments.map(f => f.id)) + 1 : 1
    setFilaments([
      ...filaments,
      {
        id: nextId,
        name: `Filamento ${filaments.length + 1}`,
        pricePerKg: 85.0,
        weightGrams: 50.0
      }
    ])
  }

  const removeFilament = (id) => {
    if (filaments.length <= 1) return
    setFilaments(filaments.filter(f => f.id !== id))
  }

  const updateFilament = (id, field, value) => {
    setFilaments(filaments.map(f => {
      if (f.id !== id) return f
      return { ...f, [field]: value }
    }))
  }

  // ── Cálculos Financeiros Detalhados ──────────────────────────────
  const calculations = useMemo(() => {
    let totalFilamentGrams = 0
    let totalFilamentCost = 0
    const filamentsBreakdown = filaments.map(f => {
      const price = parseFloat(f.pricePerKg) || 0
      const weight = parseFloat(f.weightGrams) || 0
      const cost = (price / 1000) * weight
      totalFilamentGrams += weight
      totalFilamentCost += cost
      return {
        ...f,
        cost,
        pricePerGram: price / 1000
      }
    })

    const h = parseFloat(hours) || 0
    const m = parseFloat(minutes) || 0
    const durationHours = h + (m / 60)

    const rate = parseFloat(energyRate) || 0
    const watts = parseFloat(powerWatts) || 0
    const energyCost = ((rate * watts) / 1000) * durationHours

    const addCost = parseFloat(additionalCosts) || 0

    const qtyMultiplier = Math.max(1, Number(jobQuantity) || 1)
    let totalSuppliesCost = 0
    const suppliesBreakdown = hasSupplies
      ? selectedSupplies.map((s) => {
          const used = Math.max(0, parseFloat(s.quantityUsed) || 0)
          const unitCost = Math.max(0, parseFloat(s.unitCost) || 0)
          const available = Math.max(0, parseFloat(s.availableQty) || 0)
          const subtotal = used * unitCost
          const totalNeeded = used * qtyMultiplier
          totalSuppliesCost += subtotal
          return {
            ...s,
            quantityUsed: used,
            unitCost,
            availableQty: available,
            subtotal,
            totalNeeded,
            remainingAfter: available - totalNeeded,
            exceedsStock: totalNeeded > available
          }
        })
      : []

    const paintUnit = parseFloat(paintUnitCost) || 0
    const bottles = parseFloat(paintBottles) || 0
    const paintMaterialCost = hasPainting ? paintUnit * bottles : 0
    const laborCost = hasPainting ? (parseFloat(paintLabor) || 0) : 0
    const totalPaintingCost = paintMaterialCost + laborCost

    const totalCost = totalFilamentCost + energyCost + addCost + totalSuppliesCost + totalPaintingCost

    const margin = parseFloat(profitMargin) || 0
    const suggestedPrice = totalCost * (1 + margin / 100)

    const finalPrice = customSalePrice !== '' && !isNaN(parseFloat(customSalePrice))
      ? parseFloat(customSalePrice)
      : suggestedPrice

    const netProfit = finalPrice - totalCost
    const effectiveMarginPercent = finalPrice > 0 ? (netProfit / finalPrice) * 100 : 0

    return {
      filamentsBreakdown,
      totalFilamentGrams,
      totalFilamentCost,
      durationHours,
      energyCost,
      addCost,
      suppliesBreakdown,
      totalSuppliesCost,
      paintMaterialCost,
      laborCost,
      totalPaintingCost,
      totalCost,
      suggestedPrice,
      finalPrice,
      netProfit,
      effectiveMarginPercent
    }
  }, [
    filaments,
    hours,
    minutes,
    powerWatts,
    energyRate,
    additionalCosts,
    hasSupplies,
    selectedSupplies,
    jobQuantity,
    hasPainting,
    paintUnitCost,
    paintBottles,
    paintLabor,
    profitMargin,
    customSalePrice
  ])

  const formatBRL = (val) => {
    return (val || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  }

  // ── Resumo Formatado para WhatsApp e Cópia ───────────────────────
  const generateSummaryText = () => {
    const lines = [
      `📐 *TENTAK 3D - COTAÇÃO TÉCNICA*`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━`
    ]

    if (uploadedFileSummary) {
      lines.push(`📁 *Arquivo:* ${uploadedFileSummary.fileName} (${uploadedFileSummary.slicer || 'Fatiado'})`)
    }

    lines.push(`🧵 *MATERIAL UTILIZADO (${calculations.totalFilamentGrams.toFixed(1)}g total):*`)
    calculations.filamentsBreakdown.forEach((f, idx) => {
      lines.push(`  • ${f.name || `Filamento ${idx + 1}`}: ${f.weightGrams}g @ R$ ${parseFloat(f.pricePerKg || 0).toFixed(2)}/kg ➔ ${formatBRL(f.cost)}`)
    })

    const h = parseInt(hours) || 0
    const m = parseInt(minutes) || 0
    lines.push(`\n⚡ *TEMPO & ENERGIA:*`)
    lines.push(`  • Duração: ${h}h ${m}m (${calculations.durationHours.toFixed(2)}h)`)
    lines.push(`  • Potência: ${powerWatts}W | Tarifa: R$ ${parseFloat(energyRate).toFixed(3)}/kWh`)
    lines.push(`  • Custo de Energia: ${formatBRL(calculations.energyCost)}`)

    if (calculations.addCost > 0) {
      lines.push(`\n🔧 *DESGASTE / EXTRAS:* ${formatBRL(calculations.addCost)}`)
    }

    if (hasSupplies && calculations.suppliesBreakdown.length > 0) {
      lines.push(`\n📦 *INSUMOS DO ESTOQUE:*`)
      calculations.suppliesBreakdown.forEach((s) => {
        if (s.quantityUsed > 0) {
          lines.push(`  • ${s.name}: ${s.quantityUsed} ${s.unit} → ${formatBRL(s.subtotal)}`)
        }
      })
      lines.push(`  • Total Insumos: ${formatBRL(calculations.totalSuppliesCost)}`)
    }

    if (hasPainting) {
      lines.push(`\n🎨 *PÓS-PROCESSAMENTO / PINTURA:*`)
      lines.push(`  • Tinta/Insumos: ${formatBRL(calculations.paintMaterialCost)}`)
      lines.push(`  • Mão de Obra: ${formatBRL(calculations.laborCost)}`)
      lines.push(`  • Total Pintura: ${formatBRL(calculations.totalPaintingCost)}`)
    }

    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
    lines.push(`💰 *Custo de Fabricação:* ${formatBRL(calculations.totalCost)}`)
    lines.push(`📈 *Markup de Lucro:* ${profitMargin}%`)
    lines.push(`🏷️ *VALOR FINAL DE VENDA:* ${formatBRL(calculations.finalPrice)}`)
    lines.push(`💵 *Lucro Líquido Previsto:* ${formatBRL(calculations.netProfit)} (${calculations.effectiveMarginPercent.toFixed(1)}% margem líquida)`)
    lines.push(`━━━━━━━━━━━━━━━━━━━━━━━━━━━`)
    lines.push(`Calculado via tentak.com.br/calculadora-3d`)

    return lines.join('\n')
  }

  const handleCopy = () => {
    const text = generateSummaryText()
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  const whatsappUrl = useMemo(() => {
    const text = encodeURIComponent(generateSummaryText())
    return `https://wa.me/554197208372?text=${text}`
  }, [calculations, uploadedFileSummary])

  // Código Embed iFrame
  const embedCode = `<iframe src="${window.location.origin}/calculadora-3d?embed=true" width="100%" height="920" style="border:none;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,0.5);" title="Calculadora 3D Tentak"></iframe>`

  const handleCopyEmbed = () => {
    navigator.clipboard.writeText(embedCode)
    setCopiedEmbed(true)
    setTimeout(() => setCopiedEmbed(false), 2500)
  }

  // Gráfico proporcional de custo
  const safeTotal = calculations.totalCost > 0 ? calculations.totalCost : 1
  const filamentPercent = Math.min(100, (calculations.totalFilamentCost / safeTotal) * 100)
  const energyPercent = Math.min(100, (calculations.energyCost / safeTotal) * 100)
  const addPercent = Math.min(100, (calculations.addCost / safeTotal) * 100)
  const suppliesPercent = Math.min(100, (calculations.totalSuppliesCost / safeTotal) * 100)
  const paintPercent = Math.min(100, (calculations.totalPaintingCost / safeTotal) * 100)

  return (
    <div className={`calc-page-wrapper ${isEmbed ? 'calc-page-embed' : ''}`}>
      
      {/* Barra de Navegação Superior (Ocultada em Modo Embed ou quando integrada ao Lab 3D) */}
      {!isEmbed && !isEmbeddedInLab && (
        <header className="calc-page-navbar">
          <div className="calc-nav-container">
            <button
              type="button"
              className="calc-nav-back-btn"
              onClick={handleGoHome}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="19" y1="12" x2="5" y2="12"></line>
                <polyline points="12 19 5 12 12 5"></polyline>
              </svg>
              Voltar ao Site Principal
            </button>

            <a href="/" className="calc-nav-logo" onClick={(e) => { e.preventDefault(); handleGoHome() }}>
              <img src="./assets/LogoTentak.png" alt="Tentak Logo" height="34" />
            </a>

            <div className="calc-nav-actions">
              <button
                type="button"
                className="calc-btn-embed-trigger"
                onClick={() => setShowEmbedModal(true)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="16 18 22 12 16 6"></polyline>
                  <polyline points="8 6 2 12 8 18"></polyline>
                </svg>
                Incorporar (Embed)
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Header Compacto se estiver em Modo Embed */}
      {isEmbed && (
        <div className="calc-embed-header">
          <div className="calc-embed-brand">
            <img src="./assets/LogoTentak.png" alt="Tentak" height="26" />
            <span className="calc-embed-badge">Calculadora 3D</span>
          </div>
          <a
            href="/calculadora-3d"
            target="_blank"
            rel="noopener noreferrer"
            className="calc-embed-fullscreen-btn"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 3h6v6"></path>
              <path d="M9 21H3v-6"></path>
              <path d="M21 3l-7 7"></path>
              <path d="M3 21l7-7"></path>
            </svg>
            Abrir em tela cheia
          </a>
        </div>
      )}

      {/* Hero da Subpágina (Ocultado em Modo Embed ou quando integrada ao Lab 3D) */}
      {!isEmbed && !isEmbeddedInLab && (
        <section className="calc-hero-banner">
          <div className="calc-hero-container">
            <div className="calc-hero-tag">TENTAK IDENTITY • ORÇAMENTO INTELIGENTE</div>
            <h1 className="calc-hero-title">
              Calculadora de Custos &amp; <span className="text-glow-cyan">Orçamento 3D</span>
            </h1>
            <p className="calc-hero-desc">
              Importe arquivos fatiados <strong>.3MF</strong> (Bambu Studio, OrcaSlicer, PrusaSlicer) ou calcule manualmente com suporte a múltiplos filamentos, energia e acabamento.
            </p>
          </div>
        </section>
      )}

      <main className="calc-page-main">
        <div className="calc-main-container">

          {editingJob && (
            <div
              className="tm-card"
              style={{
                marginBottom: 18,
                padding: '14px 18px',
                border: '1px solid rgba(168, 85, 247, 0.45)',
                background: 'rgba(168, 85, 247, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap'
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>
                  Editando Orçamento #{editingJob.id} — {editingJob.title}
                </div>
                <div style={{ fontSize: '0.84rem', opacity: 0.88, marginTop: 3 }}>
                  Ajuste filamentos, insumos do estoque, pintura, tempo ou margem abaixo e clique em <strong>Salvar Alterações</strong> no painel de resumo.
                  {Boolean(editingJob.filament_deducted) && (
                    <span style={{ display: 'block', marginTop: 4, color: '#fbbf24' }}>
                      Atenção: este registro já teve baixa de estoque aplicada. Se alterar pesos ou insumos, estorne e dê baixa novamente na tela de Impressões 3D.
                    </span>
                  )}
                </div>
              </div>
              {onCancelEditJob && (
                <button
                  type="button"
                  className="tm-btn tm-btn-sm tm-btn-secondary"
                  onClick={onCancelEditJob}
                >
                  Cancelar Edição
                </button>
              )}
            </div>
          )}

          {/* ÁREA DE DRAG & DROP DE ARQUIVOS 3MF */}
          <div
            className={`calc-dropzone ${isDragging ? 'dragging' : ''} ${parsingLoading ? 'loading' : ''}`}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current && fileInputRef.current.click()}
          >
            <input
              type="file"
              ref={fileInputRef}
              style={{ display: 'none' }}
              accept=".3mf,.gcode"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFileProcess(e.target.files[0])
                  e.target.value = ''
                }
              }}
            />

            <div className="calc-dropzone-content">
              <div className="calc-dropzone-icon">
                {parsingLoading ? (
                  <div className="calc-spinner"></div>
                ) : (
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                )}
              </div>

              <div className="calc-dropzone-text">
                <h3 className="calc-dropzone-title">
                  {parsingLoading ? 'Lendo metadados do arquivo 3MF...' : 'Arraste seu arquivo .3MF ou .GCODE aqui'}
                </h3>
                <p className="calc-dropzone-subtitle">
                  Suporte nativo a <strong>Bambu Studio</strong>, <strong>OrcaSlicer</strong>, <strong>PrusaSlicer</strong> e <strong>Cura</strong>. Extração 100% local e segura no seu navegador.
                </p>
              </div>

              <button
                type="button"
                className="calc-dropzone-browse-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  fileInputRef.current && fileInputRef.current.click()
                }}
              >
                Selecionar Arquivo
              </button>
            </div>
          </div>

          {/* Notificação de Sucesso do Arquivo Carregado */}
          {uploadedFileSummary && (
            <div className="calc-file-success-badge fade-in-up">
              <div className="calc-file-success-info">
                <span className="calc-file-badge-icon">{uploadedFileSummary.isGeometryEstimated ? '📐' : '✨'}</span>
                <div>
                  <strong>{uploadedFileSummary.fileName}</strong>
                  <span className="calc-file-meta-desc">
                    {uploadedFileSummary.isGeometryEstimated ? (
                      <>
                        <strong>Volume 3D Real: {uploadedFileSummary.volumeCm3} cm³</strong> • Calculado: {uploadedFileSummary.totalGrams.toFixed(1)}g (infill 20%, 3 paredes) • Duração estimada: {uploadedFileSummary.hours}h {uploadedFileSummary.minutes}m
                      </>
                    ) : (
                      <>
                        {uploadedFileSummary.slicer || 'Fatiador Detectado'} • {uploadedFileSummary.filamentsCount} filamento(s) ({uploadedFileSummary.totalGrams.toFixed(1)}g total) • Duração estimada: {uploadedFileSummary.hours}h {uploadedFileSummary.minutes}m
                      </>
                    )}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="calc-file-clear-btn"
                onClick={() => {
                  setUploadedFileSummary(null)
                  setModel3d(null)
                }}
              >
                Limpar
              </button>
            </div>
          )}

          {/* Notificação de Erro */}
          {uploadError && (
            <div className="calc-file-error-badge fade-in-up">
              <span>⚠️ {uploadError}</span>
              <button type="button" onClick={() => setUploadError(null)}>×</button>
            </div>
          )}

          {/* VISUALIZADOR 3D INTERATIVO */}
          {model3d && (
            <Viewer3D
              model={model3d}
              dimensions={modelDimensions}
              volumeCm3={modelVolumeCm3}
              fileName={uploadedFileSummary?.fileName}
              onClose={() => setModel3d(null)}
            />
          )}

          {/* Presets Rápidos */}
          <div className="calc-page-presets-bar">
            <span className="calc-presets-label">Exemplos Prontos:</span>
            <div className="calc-presets-buttons">
              {PRESETS.map(p => (
                <button
                  key={p.id}
                  type="button"
                  className="calc-preset-chip"
                  onClick={() => applyPreset(p)}
                >
                  <span>{p.icon}</span>
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* GRID PRINCIPAL: 2 COLUNAS (PARÂMETROS + RESUMO) */}
          <div className="calc-workspace-grid">

            {/* COLUNA ESQUERDA: PARÂMETROS */}
            <div className="calc-workspace-params">

              {/* SEÇÃO 1: FILAMENTOS */}
              <div className="calc-card-section">
                <div className="calc-section-header">
                  <div className="calc-section-title-wrapper">
                    <span className="calc-section-badge">1</span>
                    <h3 className="calc-section-title">Filamentos &amp; Materiais</h3>
                  </div>
                  <button
                    type="button"
                    className="calc-btn-add-filament"
                    onClick={addFilament}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="12" y1="5" x2="12" y2="19"></line>
                      <line x1="5" y1="12" x2="19" y2="12"></line>
                    </svg>
                    Adicionar Filamento
                  </button>
                </div>

                <p className="calc-section-desc">
                  Múltiplos filamentos suportados para peças bicolores, multimateriais ou com suporte solúvel. Cada filamento tem seu custo calculado separadamente.
                </p>

                <div className="calc-filaments-list">
                  {filaments.map((f, idx) => {
                    const itemCost = calculations.filamentsBreakdown.find(item => item.id === f.id)?.cost || 0
                    return (
                      <div key={f.id} className="calc-filament-item">
                        <div className="calc-filament-item-header">
                          <span className="calc-filament-tag">Filamento #{idx + 1}</span>
                          <div className="calc-filament-subtotal-badge">
                            Subtotal: <strong>{formatBRL(itemCost)}</strong>
                          </div>
                          {filaments.length > 1 && (
                            <button
                              type="button"
                              className="calc-filament-remove-btn"
                              onClick={() => removeFilament(f.id)}
                              title="Remover este filamento"
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polyline points="3 6 5 6 21 6"></polyline>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                              </svg>
                            </button>
                          )}
                        </div>

                        {dbFilaments && dbFilaments.length > 0 && (
                          <div className="tm-calc-db-bar">
                            <label>Usar bobina cadastrada no estoque (MakerOps)</label>
                            <select
                              value={f.dbFilamentId || ''}
                              onChange={(e) => selectStockFilament(f.id, e.target.value)}
                            >
                              <option value="">-- Digitar manualmente --</option>
                              {dbFilaments.map((stock) => (
                                <option key={stock.id} value={stock.id}>
                                  {stock.name} ({stock.material}) — Saldo: {Number(stock.remaining_weight_g).toFixed(0)}g | R$ {Number(stock.price_per_kg).toFixed(2)}/kg
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="calc-filament-grid">
                          <div className="calc-input-group">
                            <label className="calc-input-label">Identificação / Cor</label>
                            <input
                              type="text"
                              className="calc-input-text"
                              placeholder="Ex: PLA Preto, PETG Suporte..."
                              value={f.name}
                              onChange={(e) => updateFilament(f.id, 'name', e.target.value)}
                            />
                          </div>

                          <div className="calc-input-group">
                            <label className="calc-input-label">Preço do Carretel (R$/kg)</label>
                            <div className="calc-input-with-prefix">
                              <span className="calc-prefix">R$</span>
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                className="calc-input-number"
                                value={f.pricePerKg}
                                onChange={(e) => updateFilament(f.id, 'pricePerKg', e.target.value)}
                              />
                            </div>
                          </div>

                          <div className="calc-input-group">
                            <label className="calc-input-label">Material Usado (gramas)</label>
                            <div className="calc-input-with-suffix">
                              <input
                                type="number"
                                min="0"
                                step="0.1"
                                className="calc-input-number"
                                value={f.weightGrams}
                                onChange={(e) => updateFilament(f.id, 'weightGrams', e.target.value)}
                              />
                              <span className="calc-suffix">g</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="calc-filaments-summary-footer">
                  <span>Peso Total: <strong>{calculations.totalFilamentGrams.toFixed(1)} g</strong></span>
                  <span>Custo Total de Filamento: <strong className="text-glow-cyan">{formatBRL(calculations.totalFilamentCost)}</strong></span>
                </div>
              </div>

              {/* SEÇÃO 2: TEMPO & ENERGIA */}
              <div className="calc-card-section">
                <div className="calc-section-header">
                  <div className="calc-section-title-wrapper">
                    <span className="calc-section-badge">2</span>
                    <h3 className="calc-section-title">Tempo de Impressão &amp; Energia</h3>
                  </div>
                  <div className="calc-energy-subtotal">
                    Energia: <strong>{formatBRL(calculations.energyCost)}</strong>
                  </div>
                </div>

                <div className="calc-grid-2cols">
                  <div className="calc-input-group">
                    <label className="calc-input-label">Duração da Impressão (Fatiador)</label>
                    <div className="calc-time-inputs">
                      <div className="calc-input-with-suffix">
                        <input
                          type="number"
                          min="0"
                          className="calc-input-number"
                          value={hours}
                          onChange={(e) => setHours(e.target.value)}
                        />
                        <span className="calc-suffix">h</span>
                      </div>
                      <div className="calc-input-with-suffix">
                        <input
                          type="number"
                          min="0"
                          max="59"
                          className="calc-input-number"
                          value={minutes}
                          onChange={(e) => setMinutes(e.target.value)}
                        />
                        <span className="calc-suffix">min</span>
                      </div>
                    </div>
                    <span className="calc-input-hint">Total: {calculations.durationHours.toFixed(2)} horas</span>
                  </div>

                  <div className="calc-input-group">
                    <label className="calc-input-label">Potência da Impressora (Watts)</label>
                    <div className="calc-input-with-suffix">
                      <input
                        type="number"
                        min="0"
                        step="10"
                        className="calc-input-number"
                        value={powerWatts}
                        onChange={(e) => setPowerWatts(e.target.value)}
                      />
                      <span className="calc-suffix">W</span>
                    </div>
                    <span className="calc-input-hint">Bambu X1C/P1S (~350W), Ender (~300W)</span>
                  </div>

                  <div className="calc-input-group">
                    <label className="calc-input-label">Tarifa de Energia (R$ por kWh)</label>
                    <div className="calc-input-with-prefix">
                      <span className="calc-prefix">R$</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="calc-input-number"
                        value={energyRate}
                        onChange={(e) => setEnergyRate(e.target.value)}
                      />
                    </div>
                    <span className="calc-input-hint">Média nacional: R$ 0,85 ~ R$ 1,19/kWh</span>
                  </div>

                  <div className="calc-input-group">
                    <label className="calc-input-label">Desgaste de Máquina / Extras</label>
                    <div className="calc-input-with-prefix">
                      <span className="calc-prefix">R$</span>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        className="calc-input-number"
                        value={additionalCosts}
                        onChange={(e) => setAdditionalCosts(e.target.value)}
                      />
                    </div>
                    <span className="calc-input-hint">Bico, cola/adesivo, álcool, desgaste mecânico</span>
                  </div>
                </div>
              </div>

              {/* SEÇÃO 3: INSUMOS DO ESTOQUE */}
              <div className="calc-card-section">
                <div className="calc-section-header">
                  <div className="calc-section-title-wrapper">
                    <span className="calc-section-badge">3</span>
                    <h3 className="calc-section-title">Insumos do Estoque</h3>
                  </div>
                  <label className="calc-toggle-switch">
                    <input
                      type="checkbox"
                      checked={hasSupplies}
                      onChange={(e) => handleToggleSupplies(e.target.checked)}
                    />
                    <span className="calc-toggle-slider"></span>
                    <span className="calc-toggle-text">{hasSupplies ? 'Ativado' : 'Não se aplica'}</span>
                  </label>
                </div>

                {hasSupplies ? (
                  <div className="calc-painting-fields fade-in-up">
                    {dbInventory.length === 0 ? (
                      <p className="calc-painting-disabled-notice" style={{ margin: 0 }}>
                        Nenhum insumo cadastrado no <strong>Estoque Geral</strong> ainda. Cadastre argolas, ímãs, embalagens ou parafusos lá para selecioná-los aqui.
                      </p>
                    ) : (
                      <>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {selectedSupplies.map((row) => {
                            const breakdown = calculations.suppliesBreakdown.find((b) => b.id === row.id)
                            const exceeds = breakdown?.exceedsStock
                            const remaining = breakdown?.remainingAfter ?? row.availableQty
                            return (
                              <div
                                key={row.id}
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: 'minmax(180px, 1.8fr) 110px 120px auto',
                                  gap: 10,
                                  alignItems: 'end',
                                  padding: 10,
                                  borderRadius: 10,
                                  background: 'rgba(255,255,255,0.03)',
                                  border: exceeds
                                    ? '1px solid rgba(239, 68, 68, 0.55)'
                                    : '1px solid rgba(255,255,255,0.08)'
                                }}
                              >
                                <div className="calc-input-group" style={{ margin: 0 }}>
                                  <label className="calc-input-label">Insumo (Estoque Geral)</label>
                                  <select
                                    className="calc-input-number"
                                    value={row.inventoryItemId || ''}
                                    onChange={(e) => selectSupplyItem(row.id, e.target.value)}
                                  >
                                    {dbInventory.map((inv) => (
                                      <option key={inv.id} value={inv.id}>
                                        {inv.name} — Saldo: {inv.quantity} {inv.unit} ({formatBRL(inv.unit_cost)}/{inv.unit})
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="calc-input-group" style={{ margin: 0 }}>
                                  <label className="calc-input-label">Qtd. ({row.unit})</label>
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    className="calc-input-number"
                                    value={row.quantityUsed}
                                    onChange={(e) => updateSupplyQty(row.id, e.target.value)}
                                  />
                                </div>

                                <div style={{ fontSize: 12, lineHeight: 1.4 }}>
                                  <div>
                                    Custo: <strong>{formatBRL(breakdown?.subtotal || 0)}</strong>
                                  </div>
                                  <div style={{ color: exceeds ? '#f87171' : '#34d399' }}>
                                    {exceeds
                                      ? `Falta ${Math.abs(remaining).toFixed(2)} ${row.unit} no estoque`
                                      : `Restará: ${Number(remaining.toFixed(2))} ${row.unit}`}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  className="calc-btn-remove-filament"
                                  title="Remover insumo"
                                  onClick={() => removeSupplyRow(row.id)}
                                >
                                  ✕
                                </button>
                              </div>
                            )
                          })}
                        </div>

                        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                          <button type="button" className="calc-btn-add-filament" onClick={addSupplyRow}>
                            + Adicionar Insumo do Estoque
                          </button>
                          <span style={{ fontSize: 13 }}>
                            Total Insumos (por peça): <strong style={{ color: '#34d399' }}>{formatBRL(calculations.totalSuppliesCost)}</strong>
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <p className="calc-painting-disabled-notice">
                    Esta peça não utiliza insumos extras do estoque (argolas, ímãs, embalagens, parafusos). Ative acima para selecionar e contabilizar direto do seu Estoque Geral.
                  </p>
                )}
              </div>

              {/* SEÇÃO 4: PINTURA E PÓS-PROCESSAMENTO */}
              <div className="calc-card-section">
                <div className="calc-section-header">
                  <div className="calc-section-title-wrapper">
                    <span className="calc-section-badge">4</span>
                    <h3 className="calc-section-title">Pintura &amp; Pós-Processamento</h3>
                  </div>
                  <label className="calc-toggle-switch">
                    <input
                      type="checkbox"
                      checked={hasPainting}
                      onChange={(e) => setHasPainting(e.target.checked)}
                    />
                    <span className="calc-toggle-slider"></span>
                    <span className="calc-toggle-text">{hasPainting ? 'Ativado' : 'Não se aplica'}</span>
                  </label>
                </div>

                {hasPainting ? (
                  <div className="calc-painting-fields fade-in-up">
                    <div className="calc-grid-3cols">
                      <div className="calc-input-group">
                        <label className="calc-input-label">Custo Tinta / Frasco</label>
                        <div className="calc-input-with-prefix">
                          <span className="calc-prefix">R$</span>
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            className="calc-input-number"
                            value={paintUnitCost}
                            onChange={(e) => setPaintUnitCost(e.target.value)}
                          />
                        </div>
                      </div>

                      <div className="calc-input-group">
                        <label className="calc-input-label">Qtd. Frascos / Doses</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          className="calc-input-number"
                          value={paintBottles}
                          onChange={(e) => setPaintBottles(e.target.value)}
                        />
                      </div>

                      <div className="calc-input-group">
                        <label className="calc-input-label">Mão de Obra Pintura</label>
                        <div className="calc-input-with-prefix">
                          <span className="calc-prefix">R$</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            className="calc-input-number"
                            value={paintLabor}
                            onChange={(e) => setPaintLabor(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="calc-painting-subtotal-bar">
                      <span>Material de Pintura: <strong>{formatBRL(calculations.paintMaterialCost)}</strong></span>
                      <span>Mão de Obra: <strong>{formatBRL(calculations.laborCost)}</strong></span>
                      <span>Total Pós-Processamento: <strong className="text-glow-purple">{formatBRL(calculations.totalPaintingCost)}</strong></span>
                    </div>
                  </div>
                ) : (
                  <p className="calc-painting-disabled-notice">
                    Esta peça não requer pintura ou acabamento manual. Ative o botão acima caso queira incluir custos de tintas, primers ou mão de obra artesanal.
                  </p>
                )}
              </div>

            </div>

            {/* COLUNA DIREITA: RESUMO FINANCEIRO & PRECIFICAÇÃO */}
            <div className="calc-workspace-summary">
              
              <div className="calc-summary-card">
                <div className="calc-summary-header">
                  <span className="calc-summary-tag">RESUMO TÉCNICO</span>
                  <h3 className="calc-summary-title">Composição de Custos</h3>
                </div>

                {/* Barra de Distribuição Proporcional */}
                <div className="calc-cost-distribution-wrapper">
                  <div className="calc-cost-bar">
                    <div
                      className="calc-cost-seg seg-filament"
                      style={{ width: `${filamentPercent}%` }}
                      title={`Filamentos: ${filamentPercent.toFixed(1)}%`}
                    />
                    <div
                      className="calc-cost-seg seg-energy"
                      style={{ width: `${energyPercent}%` }}
                      title={`Energia: ${energyPercent.toFixed(1)}%`}
                    />
                    <div
                      className="calc-cost-seg seg-add"
                      style={{ width: `${addPercent}%` }}
                      title={`Desgaste/Extras: ${addPercent.toFixed(1)}%`}
                    />
                    {hasSupplies && calculations.totalSuppliesCost > 0 && (
                      <div
                        className="calc-cost-seg seg-supplies"
                        style={{ width: `${suppliesPercent}%` }}
                        title={`Insumos do Estoque: ${suppliesPercent.toFixed(1)}%`}
                      />
                    )}
                    {hasPainting && (
                      <div
                        className="calc-cost-seg seg-paint"
                        style={{ width: `${paintPercent}%` }}
                        title={`Pintura: ${paintPercent.toFixed(1)}%`}
                      />
                    )}
                  </div>
                  <div className="calc-cost-legend">
                    <span className="legend-item"><i className="legend-dot dot-filament"></i> Filamento ({filamentPercent.toFixed(0)}%)</span>
                    <span className="legend-item"><i className="legend-dot dot-energy"></i> Energia ({energyPercent.toFixed(0)}%)</span>
                    <span className="legend-item"><i className="legend-dot dot-add"></i> Desgaste ({addPercent.toFixed(0)}%)</span>
                    {hasSupplies && calculations.totalSuppliesCost > 0 && (
                      <span className="legend-item"><i className="legend-dot dot-supplies"></i> Insumos ({suppliesPercent.toFixed(0)}%)</span>
                    )}
                    {hasPainting && <span className="legend-item"><i className="legend-dot dot-paint"></i> Pintura ({paintPercent.toFixed(0)}%)</span>}
                  </div>
                </div>

                {/* Lista dos Custos Detalhados */}
                <div className="calc-breakdown-list">
                  <div className="calc-breakdown-row">
                    <span className="calc-breakdown-label">
                      <span>🧵 Custo dos Filamentos</span>
                      <small>({calculations.filamentsBreakdown.length} mat., {calculations.totalFilamentGrams.toFixed(1)}g)</small>
                    </span>
                    <span className="calc-breakdown-val">{formatBRL(calculations.totalFilamentCost)}</span>
                  </div>

                  <div className="calc-breakdown-row">
                    <span className="calc-breakdown-label">
                      <span>⚡ Consumo Elétrico</span>
                      <small>({calculations.durationHours.toFixed(2)}h @ {powerWatts}W)</small>
                    </span>
                    <span className="calc-breakdown-val">{formatBRL(calculations.energyCost)}</span>
                  </div>

                  <div className="calc-breakdown-row">
                    <span className="calc-breakdown-label">
                      <span>🔧 Desgaste / Extras Fixos</span>
                      <small>(Bico, adesivo, desgaste)</small>
                    </span>
                    <span className="calc-breakdown-val">{formatBRL(calculations.addCost)}</span>
                  </div>

                  {hasSupplies && (
                    <div className="calc-breakdown-row">
                      <span className="calc-breakdown-label">
                        <span>📦 Insumos do Estoque</span>
                        <small>({calculations.suppliesBreakdown.filter(s => s.quantityUsed > 0).length} item(ns) do estoque)</small>
                      </span>
                      <span className="calc-breakdown-val" style={{ color: '#34d399' }}>
                        {formatBRL(calculations.totalSuppliesCost)}
                      </span>
                    </div>
                  )}

                  {hasPainting && (
                    <div className="calc-breakdown-row highlight-purple">
                      <span className="calc-breakdown-label">
                        <span>🎨 Pós-Processamento / Pintura</span>
                        <small>(Tintas + Mão de obra)</small>
                      </span>
                      <span className="calc-breakdown-val">{formatBRL(calculations.totalPaintingCost)}</span>
                    </div>
                  )}

                  <div className="calc-breakdown-divider"></div>

                  <div className="calc-breakdown-row total-production-row">
                    <span className="calc-total-label">CUSTO TOTAL DE PRODUÇÃO:</span>
                    <span className="calc-total-val">{formatBRL(calculations.totalCost)}</span>
                  </div>
                </div>

                {/* PRECIFICAÇÃO E MARGEM */}
                <div className="calc-pricing-controls">
                  <div className="calc-margin-slider-group">
                    <div className="calc-slider-header">
                      <label className="calc-input-label">Margem de Lucro (% Markup)</label>
                      <span className="calc-margin-badge">{profitMargin}%</span>
                    </div>
                    <input
                      type="range"
                      min="20"
                      max="400"
                      step="5"
                      className="calc-range-slider"
                      value={profitMargin}
                      onChange={(e) => setProfitMargin(Number(e.target.value))}
                    />
                    <div className="calc-slider-quick-buttons">
                      {[50, 100, 150, 200].map(m => (
                        <button
                          key={m}
                          type="button"
                          className={`calc-quick-margin-btn ${profitMargin === m ? 'active' : ''}`}
                          onClick={() => setProfitMargin(m)}
                        >
                          {m}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="calc-suggested-vs-final">
                    <div className="calc-suggested-box">
                      <span className="calc-suggested-label">Preço Sugerido (+{profitMargin}%)</span>
                      <span className="calc-suggested-val">{formatBRL(calculations.suggestedPrice)}</span>
                    </div>

                    <div className="calc-final-price-box">
                      <div className="calc-final-price-header">
                        <label className="calc-final-label">Preço Final de Venda</label>
                        {customSalePrice !== '' && (
                          <button
                            type="button"
                            className="calc-reset-price-btn"
                            onClick={() => setCustomSalePrice('')}
                          >
                            Usar sugerido
                          </button>
                        )}
                      </div>
                      
                      {/* Flexbox perfeitamente alinhado - SEM sobreposição */}
                      <div className="calc-final-input-wrapper">
                        <span className="calc-final-prefix">R$</span>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          placeholder={calculations.suggestedPrice.toFixed(2)}
                          className="calc-input-final-price"
                          value={customSalePrice}
                          onChange={(e) => setCustomSalePrice(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* CARD DE LUCRO LÍQUIDO */}
                  <div className="calc-net-profit-card">
                    <div className="calc-net-profit-content">
                      <div>
                        <span className="calc-profit-label">LUCRO LÍQUIDO PREVISTO</span>
                        <div className="calc-profit-amount text-glow-cyan">
                          {formatBRL(calculations.netProfit)}
                        </div>
                      </div>
                      <div className="calc-effective-margin-pill">
                        <span>{calculations.effectiveMarginPercent.toFixed(1)}%</span>
                        <small>margem s/ venda</small>
                      </div>
                    </div>
                  </div>
                </div>

                {/* BOTÕES DE AÇÃO */}
                <div className="calc-actions-footer">
                  <button
                    type="button"
                    className={`calc-btn-copy ${copied ? 'copied' : ''}`}
                    onClick={handleCopy}
                  >
                    {copied ? (
                      <>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                        Orçamento Copiado!
                      </>
                    ) : (
                      <>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                        </svg>
                        Copiar Orçamento Formatado
                      </>
                    )}
                  </button>

                  {(onSaveJobToDb || (editingJob && onUpdateJobInDb)) && (
                    <div className="tm-calc-save-box">
                      <h4>
                        {editingJob
                          ? `Salvar Alterações no Orçamento #${editingJob.id}`
                          : 'Salvar Orçamento / Impressão no MakerOps'}
                      </h4>
                      <div className="tm-calc-save-grid">
                        <input
                          type="text"
                          placeholder="Nome da peça / projeto"
                          value={jobTitle}
                          onChange={(e) => setJobTitle(e.target.value)}
                        />
                        <input
                          type="text"
                          placeholder="Cliente (opcional)"
                          value={jobClient}
                          onChange={(e) => setJobClient(e.target.value)}
                        />
                        <input
                          type="number"
                          min="1"
                          placeholder="Qtd"
                          value={jobQuantity}
                          onChange={(e) => setJobQuantity(e.target.value)}
                        />
                        <select value={jobStatus} onChange={(e) => setJobStatus(e.target.value)}>
                          <option value="orcamento">Status: Orçamento</option>
                          <option value="fila">Status: Na Fila</option>
                          <option value="imprimindo">Status: Imprimindo</option>
                          <option value="concluido">Status: Concluído</option>
                          <option value="cancelado">Status: Cancelado</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        placeholder="Observações (opcional)"
                        value={jobNotes}
                        onChange={(e) => setJobNotes(e.target.value)}
                        style={{ width: '100%', marginTop: 8 }}
                      />
                      {!(editingJob && Boolean(editingJob.filament_deducted)) && (
                        <label className="tm-checkbox-row">
                          <input
                            type="checkbox"
                            checked={deductOnSave}
                            onChange={(e) => setDeductOnSave(e.target.checked)}
                          />
                          <span>Dar baixa automática no estoque (filamentos e insumos vinculados)</span>
                        </label>
                      )}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="tm-btn tm-btn-primary"
                          onClick={handleSaveJobToMakerOps}
                          disabled={savingJob}
                          style={{ flex: 1 }}
                        >
                          {savingJob
                            ? 'Salvando...'
                            : editingJob
                              ? 'Salvar Alterações'
                              : 'Salvar no MakerOps'}
                        </button>
                        {editingJob && onCancelEditJob && (
                          <button
                            type="button"
                            className="tm-btn tm-btn-secondary"
                            onClick={onCancelEditJob}
                            disabled={savingJob}
                          >
                            Cancelar
                          </button>
                        )}
                      </div>
                      {saveFeedback && (
                        <div className="tm-toast tm-toast-success" style={{ margin: 0 }}>
                          {saveFeedback}{' '}
                          {onNavigateToJobs && (
                            <button
                              type="button"
                              className="tm-link-btn"
                              onClick={onNavigateToJobs}
                            >
                              Ver Impressões →
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="calc-btn-whatsapp"
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.299.045-.677.063-1.092-.069-.252-.08-.575-.187-.988-.365-1.739-.751-2.874-2.502-2.961-2.617-.087-.116-.708-.94-.708-1.793s.448-1.273.607-1.446c.159-.173.346-.217.462-.217l.332.006c.106.005.249-.04.39.298.144.347.491 1.2.534 1.287.043.087.072.188.014.304-.058.116-.087.188-.173.289l-.26.304c-.087.086-.177.18-.076.354.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86s.274.072.376-.043c.101-.116.433-.506.549-.68.116-.173.231-.145.39-.087s1.011.477 1.184.564.289.13.332.202c.045.072.045.419-.1.824zm-3.423-10.416c-4.417 0-8 3.584-8 8.001 0 1.411.368 2.738 1.01 3.889l-1.018 3.714 3.821-.998c1.109.605 2.378.954 3.731.954 4.416 0 8-3.584 8-8.001 0-4.417-3.584-8-8-8z" />
                    </svg>
                    Solicitar via WhatsApp
                  </a>

                  {!isEmbed && (
                    <button
                      type="button"
                      className="calc-btn-embed-code"
                      onClick={() => setShowEmbedModal(true)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="16 18 22 12 16 6"></polyline>
                        <polyline points="8 6 2 12 8 18"></polyline>
                      </svg>
                      Código para Incorporar (Embed)
                    </button>
                  )}
                </div>

              </div>

            </div>

          </div>

        </div>
      </main>

      {/* MODAL DE CÓDIGO EMBED */}
      {showEmbedModal && (
        <div className="calc-modal-backdrop" onClick={() => setShowEmbedModal(false)}>
          <div className="calc-modal-window calc-embed-code-modal" onClick={e => e.stopPropagation()}>
            <div className="calc-modal-header">
              <div className="calc-modal-header-left">
                <div className="calc-modal-icon-badge">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="16 18 22 12 16 6"></polyline>
                    <polyline points="8 6 2 12 8 18"></polyline>
                  </svg>
                </div>
                <div>
                  <h3 className="calc-modal-title">Incorporar no seu Site</h3>
                  <p className="calc-modal-subtitle">Use esta calculadora em qualquer site ou loja via iFrame</p>
                </div>
              </div>
              <button className="calc-modal-close-btn" onClick={() => setShowEmbedModal(false)}>×</button>
            </div>

            <div className="calc-embed-code-body">
              <p className="calc-embed-code-desc">
                Copie o código HTML abaixo e cole no seu site (WordPress, Shopify, Webflow, Notion, etc.):
              </p>
              
              <div className="calc-embed-snippet-box">
                <code>{embedCode}</code>
              </div>

              <div className="calc-embed-modal-actions">
                <button
                  type="button"
                  className={`calc-btn-copy ${copiedEmbed ? 'copied' : ''}`}
                  onClick={handleCopyEmbed}
                >
                  {copiedEmbed ? 'Código Copiado com Sucesso!' : 'Copiar Código HTML'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
