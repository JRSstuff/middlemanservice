# SAFU live access test for get-video (Makkin, tracker task #63)
# Run from the Makkin_Tasks folder after live_access_seed.sql:
#   powershell -ExecutionPolicy Bypass -File supabase\tests\live_access_test.ps1
# It signs in as 4 different users, calls the live get-video function, and prints PASS or FAIL for each case.
# The signed links are never printed. Set SAFU_URL, SAFU_ANON and SAFU_TEST_PW in your terminal first.
$ErrorActionPreference = "Stop"
$url      = $env:SAFU_URL      # e.g. https://<project-ref>.supabase.co
$anon     = $env:SAFU_ANON     # publishable key only, never the secret key
$pw       = $env:SAFU_TEST_PW  # password of the throwaway test users (set in your terminal, not in this file)
$endpoint = "$url/functions/v1/get-video"

$DEAL_A = "d0d0d0d0-0000-0000-0000-00000000000a"   # has a dispute
$DEAL_B = "d0d0d0d0-0000-0000-0000-00000000000b"   # no dispute
$V1 = "e0e0e0e0-0000-0000-0000-000000000001"       # deal A, available
$V2 = "e0e0e0e0-0000-0000-0000-000000000002"       # deal B, available
$V3 = "e0e0e0e0-0000-0000-0000-000000000003"       # deal A, deleted by retention
$UNKNOWN = "e0e0e0e0-0000-0000-0000-0000000000ff"  # does not exist

function Get-Token([string]$email) {
  $body = @{ email = $email; password = $pw } | ConvertTo-Json
  $r = Invoke-RestMethod -Method Post -Uri "$url/auth/v1/token?grant_type=password" -Headers @{ apikey = $anon } -ContentType "application/json" -Body $body
  return $r.access_token
}

function Call-Fn([string]$token, [string]$json) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Method Post -Uri $endpoint -Headers @{ apikey = $anon; Authorization = "Bearer $token" } -ContentType "application/json" -Body $json
    return @{ status = [int]$r.StatusCode; body = [string]$r.Content }
  } catch {
    $resp = $_.Exception.Response
    if ($null -eq $resp) { return @{ status = 0; body = [string]$_.Exception.Message } }
    $reader = New-Object System.IO.StreamReader($resp.GetResponseStream())
    return @{ status = [int]$resp.StatusCode; body = [string]$reader.ReadToEnd() }
  }
}

function J($h) { return ($h | ConvertTo-Json -Compress) }

Write-Host "Signing in as the test users..."
$tokens = @{
  buyer    = Get-Token "buyer1@safu.test"
  seller   = Get-Token "seller1@safu.test"
  staff    = Get-Token "staff1@safu.test"
  outsider = Get-Token "tester@safu.test"
  anon     = $anon
}

$cases = @(
  @{ name = "Buyer opens a video of their own deal";             who = "buyer";    body = (J @{ videoId = $V1 });  status = 200; want = "url" },
  @{ name = "Seller opens a video of their own deal";            who = "seller";   body = (J @{ videoId = $V1 });  status = 200; want = "url" },
  @{ name = "Outsider tries to open a deal's video";             who = "outsider"; body = (J @{ videoId = $V1 });  status = 404; want = "VIDEO_NOT_FOUND" },
  @{ name = "Staff opens a video of a deal WITH a dispute";      who = "staff";    body = (J @{ videoId = $V1 });  status = 200; want = "url" },
  @{ name = "Staff tries a video of a deal with NO dispute";     who = "staff";    body = (J @{ videoId = $V2 });  status = 404; want = "VIDEO_NOT_FOUND" },
  @{ name = "Buyer opens a video of deal B (their own)";         who = "buyer";    body = (J @{ videoId = $V2 });  status = 200; want = "url" },
  @{ name = "Outsider tries deal B video";                       who = "outsider"; body = (J @{ videoId = $V2 });  status = 404; want = "VIDEO_NOT_FOUND" },
  @{ name = "Buyer opens a video removed by the retention job";  who = "buyer";    body = (J @{ videoId = $V3 });  status = 410; want = "VIDEO_DELETED" },
  @{ name = "Buyer asks for a video that does not exist";        who = "buyer";    body = (J @{ videoId = $UNKNOWN }); status = 404; want = "VIDEO_NOT_FOUND" },
  @{ name = "Not signed in";                                     who = "anon";     body = (J @{ videoId = $V1 });  status = 401; want = "" },
  @{ name = "Bad video id (not a uuid)";                         who = "buyer";    body = (J @{ videoId = "hello" }); status = 400; want = "BAD_REQUEST" },
  @{ name = "Buyer lists the videos of deal A";                  who = "buyer";    body = (J @{ dealId = $DEAL_A }); status = 200; want = "count:1" },
  @{ name = "Outsider lists the videos of deal A";               who = "outsider"; body = (J @{ dealId = $DEAL_A }); status = 200; want = "count:0" },
  @{ name = "Staff lists deal A (has a dispute)";                who = "staff";    body = (J @{ dealId = $DEAL_A }); status = 200; want = "count:1" },
  @{ name = "Staff lists deal B (no dispute)";                   who = "staff";    body = (J @{ dealId = $DEAL_B }); status = 200; want = "count:0" }
)

$results = @()
$i = 0
foreach ($c in $cases) {
  $i++
  $res = Call-Fn $tokens[$c.who] $c.body
  $ok = ($res.status -eq $c.status)
  $shown = $res.body
  if ($ok -and $c.want -eq "url") {
    $ok = ($res.body -match '"url"'); $shown = "(5-minute link issued)"
  } elseif ($ok -and $c.want -like "count:*") {
    $n = [int]($c.want.Split(":")[1])
    $got = @(($res.body | ConvertFrom-Json).videos).Count
    $ok = ($got -eq $n); $shown = "videos listed: $got"
  } elseif ($ok -and $c.want) {
    $ok = ($res.body -match [regex]::Escape($c.want))
  }
  if ($shown.Length -gt 70) { $shown = $shown.Substring(0, 70) + "..." }
  $results += [pscustomobject]@{
    No = $i; Case = $c.name; Expected = "$($c.status) $($c.want)".Trim(); Got = $res.status
    Result = $(if ($ok) { "PASS" } else { "FAIL" }); Detail = $shown
  }
}

$results | Format-Table -AutoSize -Wrap
$passed = @($results | Where-Object { $_.Result -eq "PASS" }).Count
Write-Host ("{0} of {1} cases passed  ({2})" -f $passed, $results.Count, (Get-Date -Format "yyyy-MM-dd HH:mm"))
if (Test-Path "docs") {
  $results | Export-Csv -NoTypeInformation -Encoding UTF8 "docs\TEST_RESULTS_live_video_access.csv"
  Write-Host "Saved docs\TEST_RESULTS_live_video_access.csv"
}
